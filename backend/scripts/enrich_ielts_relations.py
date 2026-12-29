#!/usr/bin/env python3
"""
Batch-enrich & POS-audit all IELTS 22-chapter words in SQLite with verified:
  - Corrected POS (n. / v. / adj. / adv. / phr.)
  - Strict same-POS IELTS synonyms (2-3)
  - Strict same-POS antonyms (0-2, empty for concrete nouns)
  - Morphological word family (0-2)
  - Authentic IELTS collocations (1-2)
  - Concise Chinese root/memory hint (when missing)

Saves checkpoint to SQLite after every batch and enforces strict post-LLM
POS & semantic sanity validation before committing.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sqlite3
import sys
import time
from pathlib import Path
from typing import Any

import httpx

VALID_POS = {"n.", "v.", "adj.", "adv.", "phr."}
ENGLISH_TERM_RE = re.compile(r"^[A-Za-z][A-Za-z\s'-]{1,42}$")

SYSTEM_PROMPT = """你是资深雅思词汇教研与词典编纂专家。任务：批量为给定雅思单词校验词性并生成高质量、严格同词性的知识图谱关联数据。

硬性规则（必须100%遵守）：
1. 返回严格 JSON 对象：{"items": [ ... ]}，每项字段：
   - "id": 原样返回输入的词 id
   - "pos": 严格校正后的核心词性，仅允许 "n." | "v." | "adj." | "adv." | "phr."（如短语动词 take up 必须为 "phr."，形容词 abnormal 为 "adj."）
   - "syn": 2-3 个【必须与 pos 严格同词性】的雅思地道同义替换英文词/短语（形容词只能配形容词，动词只能配动词，名词只能配名词；禁止重复原词；纯英文小写）
   - "ant": 0-2 个【必须与 pos 严格同词性】的真实反义词（具体事物名词如 volcano/hydrogen 无反义词则填 []，绝不硬凑）
   - "fam": 0-2 个真实同词根/词族衍生英文词（如 abnormal -> ["abnormality","abnormally","normal"]；无则 []）
   - "col": 1-2 个高频雅思真题英文搭配（2-4 词短语，如 ["abnormal weather","abnormal behavior"]）
   - "ety": 极简中文词根/联想助记（18字以内，无明显词根可留空 ""）
2. 严禁跨词性滥配！形容词的 syn/ant 绝不能出现名词。
3. 严禁输出 Markdown 代码块以外的多余解释文字，只输出纯 JSON。"""


def load_env(env_path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if not env_path.exists():
        return env
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def ensure_relations_column(conn: sqlite3.Connection) -> None:
    cols = {r[1] for r in conn.execute("PRAGMA table_info(vocab_words)")}
    if "relations_json" not in cols:
        conn.execute("ALTER TABLE vocab_words ADD COLUMN relations_json JSON DEFAULT '{}' NOT NULL")
        conn.commit()


def clean_term_list(
    raw: Any,
    lemma_low: str,
    max_items: int,
    banned: set[str] | None = None,
    pos_lookup: dict[str, set[str]] | None = None,
    expected_pos: str | None = None,
) -> tuple[list[str], int]:
    """Filter English terms, enforce uniqueness, and drop known cross-POS mismatches."""
    if not isinstance(raw, list):
        return [], 0
    out: list[str] = []
    seen = set(banned or set())
    seen.add(lemma_low)
    dropped_cross_pos = 0

    for item in raw:
        if not isinstance(item, str):
            continue
        term = re.sub(r"\s+", " ", item.strip())
        low = term.lower()
        if not term or low in seen or not ENGLISH_TERM_RE.match(term):
            continue
        # Cross-POS audit against our own DB vocabulary (only when term is an unambiguous single-POS word in DB)
        if pos_lookup and expected_pos and expected_pos != "phr.":
            known_poses = pos_lookup.get(low)
            if known_poses and expected_pos not in known_poses and "phr." not in known_poses:
                # e.g., expected adj. but DB knows this word strictly as n.
                dropped_cross_pos += 1
                continue
        seen.add(low)
        out.append(term)
        if len(out) >= max_items:
            break
    return out, dropped_cross_pos


def extract_json_object(text: str) -> dict[str, Any]:
    s = text.strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    start = s.find("{")
    end = s.rfind("}")
    if start >= 0 and end > start:
        s = s[start : end + 1]
    return json.loads(s)


async def call_llm_batch(
    client: httpx.AsyncClient,
    base_url: str,
    api_key: str,
    model: str,
    batch: list[dict[str, str]],
) -> tuple[list[dict[str, Any]], int, int]:
    lines = [
        f'{w["id"]}|{w["lemma"]}|{w["pos"]}|{w["zh"][:24]}'
        for w in batch
    ]
    user_prompt = "按规则批量处理以下雅思词（格式: id|lemma|当前pos|释义）：\n" + "\n".join(lines)

    payload = {
        "model": model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    last_err: Exception | None = None
    for attempt in range(3):
        try:
            resp = await client.post(
                f"{base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json=payload,
                timeout=120.0,
            )
            resp.raise_for_status()
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            parsed = extract_json_object(content)
            items = parsed.get("items") or parsed.get("words") or []
            usage = data.get("usage") or {}
            return items, int(usage.get("prompt_tokens", 0)), int(usage.get("completion_tokens", 0))
        except Exception as e:
            last_err = e
            await asyncio.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Batch failed after 3 attempts: {last_err}")


async def run(args: argparse.Namespace) -> None:
    db_path = Path(args.db)
    env = load_env(Path(args.env))
    api_key = args.api_key or env.get("LLM_API_KEY") or env.get("DASHSCOPE_API_KEY") or os.getenv("LLM_API_KEY", "")
    base_url = args.base_url or env.get("LLM_BASE_URL") or "https://dashscope.aliyuncs.com/compatible-mode/v1"
    model = args.model or env.get("LLM_MODEL") or env.get("LLM_DEFAULT_MODEL") or "qwen-plus"

    if not api_key:
        print("ERROR: Missing LLM API key", file=sys.stderr)
        sys.exit(1)

    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=10000;")
    ensure_relations_column(conn)

    # Build global lemma -> set(pos) lookup from entire DB for cross-POS validation
    pos_lookup: dict[str, set[str]] = {}
    for lemma, pos in conn.execute("SELECT lemma, pos FROM vocab_words"):
        low = lemma.strip().lower()
        pos_lookup.setdefault(low, set()).add(pos.strip())

    # Select target IELTS words that still need enrichment (or missing relations_json)
    rows = conn.execute(
        """
        SELECT id, lemma, pos, core_meaning_zh, etymology_hint, ielts_synonyms_json, collocations_json, relations_json
        FROM vocab_words
        WHERE chapter_id NOT LIKE 'dk%'
          AND owner_user_id IS NULL
        ORDER BY
          CASE WHEN lower(lemma) = 'abnormal' THEN 0 ELSE 1 END,
          chapter_id ASC,
          id ASC
        """
    ).fetchall()

    pending: list[dict[str, Any]] = []
    for r in rows:
        wid, lemma, pos, zh, ety, syn_raw, col_raw, rel_raw = r
        try:
            rel_obj = json.loads(rel_raw) if isinstance(rel_raw, str) and rel_raw.strip() else (rel_raw or {})
        except Exception:
            rel_obj = {}
        try:
            syn_list = json.loads(syn_raw) if isinstance(syn_raw, str) else (syn_raw or [])
        except Exception:
            syn_list = []

        # Skip words already enriched by this pipeline unless --force
        if not args.force and isinstance(rel_obj, dict) and rel_obj.get("audited") is True:
            continue
        # Preserve handcrafted 60 builtin words' synonyms if already present, still fill antonyms/family if not audited
        pending.append(
            {
                "id": wid,
                "lemma": lemma,
                "pos": pos,
                "zh": zh,
                "existing_ety": ety or "",
                "existing_syn": syn_list if isinstance(syn_list, list) else [],
            }
        )

    if args.limit > 0:
        pending = pending[: args.limit]

    print(f"Model={model} | Pending IELTS words={len(pending)} | BatchSize={args.batch_size} | Concurrency={args.concurrency}")
    if not pending:
        print("Nothing to enrich — all IELTS words are already audited.")
        return

    batches = [pending[i : i + args.batch_size] for i in range(0, len(pending), args.batch_size)]
    sem = asyncio.Semaphore(args.concurrency)

    total_prompt_tok = 0
    total_comp_tok = 0
    total_updated = 0
    total_pos_fixed = 0
    total_cross_pos_dropped = 0
    t0 = time.time()

    async with httpx.AsyncClient() as client:
        async def process_one(b_idx: int, batch: list[dict[str, Any]]) -> None:
            nonlocal total_prompt_tok, total_comp_tok, total_updated, total_pos_fixed, total_cross_pos_dropped
            by_id = {w["id"]: w for w in batch}
            async with sem:
                items, p_tok, c_tok = await call_llm_batch(client, base_url, api_key, model, batch)

            total_prompt_tok += p_tok
            total_comp_tok += c_tok

            updates = []
            for item in items:
                if not isinstance(item, dict):
                    continue
                wid = str(item.get("id", "")).strip()
                orig = by_id.get(wid)
                if not orig:
                    continue
                lemma_low = orig["lemma"].strip().lower()
                new_pos = str(item.get("pos", orig["pos"])).strip()
                if new_pos not in VALID_POS:
                    new_pos = orig["pos"] if orig["pos"] in VALID_POS else "n."
                if new_pos != orig["pos"]:
                    total_pos_fixed += 1

                # Preserve existing curated synonyms for the original 60 words if non-empty; otherwise use LLM verified synonyms
                syn_source = orig["existing_syn"] if len(orig["existing_syn"]) >= 2 else item.get("syn", [])
                syns, drop1 = clean_term_list(
                    syn_source, lemma_low, max_items=3, pos_lookup=pos_lookup, expected_pos=new_pos
                )
                ants, drop2 = clean_term_list(
                    item.get("ant", []),
                    lemma_low,
                    max_items=2,
                    banned={x.lower() for x in syns},
                    pos_lookup=pos_lookup,
                    expected_pos=new_pos,
                )
                fams, _ = clean_term_list(
                    item.get("fam", []),
                    lemma_low,
                    max_items=3,
                    banned={x.lower() for x in syns} | {x.lower() for x in ants},
                )
                cols, _ = clean_term_list(item.get("col", []), lemma_low, max_items=3)
                total_cross_pos_dropped += drop1 + drop2

                llm_ety = str(item.get("ety", "") or "").strip()
                final_ety = orig["existing_ety"].strip() or (llm_ety if len(llm_ety) <= 60 else llm_ety[:60])

                rel_payload = {
                    "antonyms": ants,
                    "wordFamily": fams,
                    "audited": True,
                }
                updates.append(
                    (
                        new_pos,
                        final_ety or None,
                        json.dumps(syns, ensure_ascii=False),
                        json.dumps(cols, ensure_ascii=False),
                        json.dumps(rel_payload, ensure_ascii=False),
                        wid,
                    )
                )

            if updates:
                conn.executemany(
                    """
                    UPDATE vocab_words
                    SET pos = ?,
                        etymology_hint = ?,
                        ielts_synonyms_json = ?,
                        collocations_json = ?,
                        relations_json = ?
                    WHERE id = ?
                    """,
                    updates,
                )
                conn.commit()
                total_updated += len(updates)

            # Estimate cost on qwen-plus Beijing pricing (~0.0008/1k in, ~0.002/1k out)
            est_rmb = (total_prompt_tok * 0.0008 + total_comp_tok * 0.002) / 1000.0
            elapsed = time.time() - t0
            print(
                f"[Batch {b_idx + 1}/{len(batches)}] updated={len(updates)}/{len(batch)} | "
                f"total={total_updated}/{len(pending)} | pos_fixed={total_pos_fixed} | "
                f"cross_pos_dropped={total_cross_pos_dropped} | "
                f"tokens={total_prompt_tok}+{total_comp_tok} (~¥{est_rmb:.3f}) | {elapsed:.1f}s",
                flush=True,
            )

        await asyncio.gather(*(process_one(i, b) for i, b in enumerate(batches)))

    est_rmb = (total_prompt_tok * 0.0008 + total_comp_tok * 0.002) / 1000.0
    print(
        f"\nDONE! Updated={total_updated}, pos_fixed={total_pos_fixed}, "
        f"cross_pos_dropped={total_cross_pos_dropped}, "
        f"tokens=({total_prompt_tok} in / {total_comp_tok} out), est_cost=¥{est_rmb:.3f}"
    )

    # Print sample check including abnormal
    print("\n=== SPOT CHECK ===")
    for row in conn.execute(
        """
        SELECT lemma, pos, ielts_synonyms_json, collocations_json, relations_json, etymology_hint
        FROM vocab_words
        WHERE lower(lemma) IN ('abnormal', 'take up', 'catastrophic', 'atmosphere', 'calamity')
        ORDER BY lemma
        """
    ):
        print(row)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--db", default="/var/www/lexiquest/backend/data/lexiquest.db")
    p.add_argument("--env", default="/var/www/lexiquest/backend/.env")
    p.add_argument("--api-key", default="")
    p.add_argument("--base-url", default="")
    p.add_argument("--model", default="")
    p.add_argument("--batch-size", type=int, default=35)
    p.add_argument("--concurrency", type=int, default=5)
    p.add_argument("--limit", type=int, default=0, help="0 = all pending words")
    p.add_argument("--force", action="store_true")
    args = p.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
