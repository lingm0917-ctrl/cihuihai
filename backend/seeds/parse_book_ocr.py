from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path
from spellchecker import SpellChecker

import os

OCR_PATH = Path(os.environ.get("IELTS_OCR_JSONL", "./ocr_raw.jsonl"))
OUT_DIR = Path(__file__).resolve().parent

CHAPTER_RANGES: list[tuple[int, int, str, int, str, str, str, list[str], str]] = [
    (10, 29, "ch01_nature_geography", 1, "自然地理", "Nature & Geography", "极地求生 · Polar Survival", ["survival", "mystery"], "#10B981"),
    (30, 39, "ch02_botany_flora", 2, "植物研究", "Botany & Flora", "雨林温室谜案 · Botanical Vault", ["mystery", "survival"], "#22C55E"),
    (40, 53, "ch03_wildlife_zoology", 3, "动物保护", "Wildlife & Conservation", "东非保护区追踪 · Savanna Watch", ["survival", "mystery"], "#84CC16"),
    (54, 61, "ch04_space_exploration", 4, "太空探索", "Space Exploration", "木卫二深空电报 · Signal from Europa", ["scifi", "survival"], "#818CF8"),
    (62, 93, "ch05_education_campus", 5, "学校教育", "Education & Campus", "伦敦留学轻喜剧 · 3 AM Rescue", ["sitcom", "mystery"], "#F59E0B"),
    (94, 103, "ch06_tech_innovation", 6, "科技发明", "Tech & Innovation", "密室算法疑云 · Midnight Vault", ["mystery", "scifi"], "#38BDF8"),
    (104, 111, "ch07_culture_history", 7, "文化历史", "Culture & History", "大英博物馆手稿 · The Missing Folio", ["mystery"], "#D97706"),
    (112, 117, "ch08_language_evolution", 8, "语言演化", "Language Evolution", "密码破译室 · Cipher Room", ["mystery", "sitcom"], "#A78BFA"),
    (118, 131, "ch09_leisure_sports", 9, "娱乐运动", "Leisure & Sports", "温布尔登幕后 · Centre Court", ["sitcom", "business"], "#FB923C"),
    (132, 143, "ch10_materials_objects", 10, "物品材料", "Objects & Materials", "工匠修复坊 · Artisan Workshop", ["mystery", "scifi"], "#94A3B8"),
    (144, 153, "ch11_fashion_trends", 11, "时尚潮流", "Fashion & Trends", "米兰秀场前夜 · Runway Eve", ["business", "sitcom"], "#F472B6"),
    (154, 167, "ch12_diet_health", 12, "饮食健康", "Diet & Nutrition", "深夜味觉实验室 · Culinary Lab", ["sitcom", "mystery"], "#34D399"),
    (168, 179, "ch13_architecture", 13, "建筑场所", "Architecture & Urban", "百年剧场蓝图 · Blueprint Mystery", ["mystery", "business"], "#EAB308"),
    (180, 191, "ch14_transport_travel", 14, "交通旅行", "Transport & Travel", "夜行快车误点夜 · Night Express", ["mystery", "sitcom"], "#06B6D4"),
    (192, 205, "ch15_government_policy", 15, "国家政府", "Government & Policy", "市政厅危机公关 · Policy Crisis", ["business", "mystery"], "#6366F1"),
    (206, 221, "ch16_society_economy", 16, "社会经济", "Society & Economy", "金融城 48 小时 · City Meltdown", ["business"], "#F59E0B"),
    (222, 231, "ch17_law_crime", 17, "法律法规", "Law & Justice", "伦敦庭审反转 · Final Verdict", ["mystery", "business"], "#EF4444"),
    (232, 249, "ch18_conflict_security", 18, "沙场争锋", "Conflict & Security", "停火谈判桌 · Ceasefire Protocol", ["mystery", "survival"], "#F43F5E"),
    (250, 261, "ch19_social_roles", 19, "社会角色", "Social Roles", "伦敦合租观察日记 · Flatmates", ["sitcom"], "#EC4899"),
    (262, 283, "ch20_behavior_actions", 20, "行为动作", "Human Behavior", "行为心理实验 · Mind Game", ["mystery", "sitcom"], "#14B8A6"),
    (284, 315, "ch21_mind_wellness", 21, "身心健康", "Mind & Wellness", "午夜诊疗室 · Night Clinic", ["sitcom", "mystery"], "#2DD4BF"),
    (316, 320, "ch22_time_logic", 22, "时间逻辑", "Time & Logic", "钟楼循环事件 · Clocktower Loop", ["scifi", "mystery"], "#C084FC"),
]

HEADWORD_RE = re.compile(r"^([a-zA-Z][a-zA-Z'-]{1,28}(?:\s+[a-zA-Z][a-zA-Z'-]{1,18})?)\s*[/／|丿(【\[]")
POS_PREFIX_RE = re.compile(
    r"^(?:(n|v|vt|vi|adj|adv|prep|conj|pron|num|int|v\s*/\s*n|n\s*/\s*v|adj\s*/\s*n)\.?\s+)(.+)$",
    re.IGNORECASE,
)
CJK_RE = re.compile(r"[\u4e00-\u9fff]")
STOP_MARKER_RE = re.compile(r"^[\[\【〔（(]?\s*(例|搭|记|同|反|派|拓)\s*[\]\】〕）)]")

UK_EQUIVALENTS = [
    ("ise", "ize"),
    ("ised", "ized"),
    ("ising", "izing"),
    ("isation", "ization"),
    ("our", "or"),
    ("ours", "ors"),
    ("oured", "ored"),
    ("ouring", "oring"),
    ("re", "er"),
    ("logue", "log"),
    ("mould", "mold"),
    ("defence", "defense"),
    ("offence", "offense"),
    ("licence", "license"),
    ("practise", "practice"),
    ("centre", "center"),
    ("metre", "meter"),
    ("theatre", "theater"),
    ("colour", "color"),
    ("behaviour", "behavior"),
    ("labour", "labor"),
    ("neighbour", "neighbor"),
    ("harbour", "harbor"),
    ("humour", "humor"),
    ("flavour", "flavor"),
    ("programme", "program"),
    ("catalogue", "catalog"),
    ("dialogue", "dialog"),
    ("archaeology", "archeology"),
    ("paediatric", "pediatric"),
    ("anaemia", "anemia"),
    ("oestrogen", "estrogen"),
    ("aluminium", "aluminum"),
    ("sulphur", "sulfur"),
    ("tyre", "tire"),
    ("storey", "story"),
    ("jewellery", "jewelry"),
    ("cheque", "check"),
    ("kerb", "curb"),
    ("plough", "plow"),
    ("draught", "draft"),
    ("grey", "gray"),
]

# Explicit OCR visual confusions observed in serif/sans orange headers
OCR_FIX_SUBS = [
    ("rn", "m"),
    ("m", "rn"),
    ("nn", "ri"),
    ("ii", "ll"),
    ("l", "i"),
    ("i", "l"),
    ("t", "i"),
    ("o", "a"),
    ("c", "e"),
    ("n", "r"),
]


def is_valid_english_word(sc: SpellChecker, word: str) -> bool:
    if word in sc:
        return True
    if "-" in word:
        parts = [p for p in word.split("-") if p]
        return len(parts) >= 2 and all(is_valid_english_word(sc, p) for p in parts)
    for uk, us in UK_EQUIVALENTS:
        if word == uk:
            return True
        if word.endswith(uk) and len(word) > len(uk) + 2:
            if (word[: -len(uk)] + us) in sc:
                return True
    return False


def repair_lemma(sc: SpellChecker, raw: str) -> str | None:
    w = raw.strip().lower()
    if len(w) < 2:
        return None

    # Multi-word phrase: every token must be valid English
    if " " in w:
        parts = w.split()
        if len(parts) > 2:
            return None
        if all(is_valid_english_word(sc, p) for p in parts):
            return " ".join(parts)
        return None

    if is_valid_english_word(sc, w):
        return w

    # Try specific OCR visual confusions first (e.g. tomado->tornado, sunnse->sunrise)
    for src, dst in OCR_FIX_SUBS:
        if src in w:
            for m in re.finditer(re.escape(src), w):
                cand = w[: m.start()] + dst + w[m.end() :]
                if is_valid_english_word(sc, cand):
                    return cand

    # Try missing leading letter (right-column edge clip: ecturer->lecturer, uncil->council)
    if len(w) >= 4:
        lead_hits = [ch + w for ch in "abcdefghijklmnopqrstuvwxyz" if is_valid_english_word(sc, ch + w)]
        if len(lead_hits) == 1:
            return lead_hits[0]

    # Try edit-distance-1 correction from pyspellchecker
    cands = sc.edit_distance_1(w)
    known = sorted(sc.known(cands), key=lambda x: sc.word_usage_frequency(x), reverse=True)
    if known:
        best = known[0]
        # Only accept if lengths are close and first or last chars align reasonably
        if abs(len(best) - len(w)) <= 1 and len(best) >= 4:
            return best

    return None


def compact_zh(text: str) -> str:
    s = re.sub(
        r"(?<=[\u4e00-\u9fff，。；、：！？（）【】《》“”‘’…—])\s+(?=[\u4e00-\u9fff，。；、：！？（）【】《》“”‘’…—])",
        "",
        text,
    )
    # Remove leaked [例] markers or OCR junk brackets
    s = re.sub(r"[〔\[\【（(]\s*例\s*[〕\]\】）)].*$", "", s)
    s = re.sub(r"\[[^\]]{0,10}\]", "", s)
    s = re.sub(r"（\s*=\s*[a-zA-Z\s-]+\s*）", "", s)
    s = s.replace("“““", "……").replace("‘‘‘", "……").replace("啲", "的").replace("稔定", "稳定")
    # Strip garbled leading OCR POS prefix before first Chinese char (e.g. "ldj. ", "vJn ", "•' ", "n• ")
    s = re.sub(r"^[\"'‘’“”•·\-.,/a-zA-Z\s]{1,8}(?=[\u4e00-\u9fff（])", "", s)
    s = re.sub(r"\ba\s*dj\.?\s*", "adj. ", s)
    s = re.sub(r"\s+(n|v|adj|adv)\s+(?=[\u4e00-\u9fff（])", r" \1. ", s)
    s = re.sub(r"\s+", " ", s).strip(" ；;，,•·")
    return s


def normalize_pos(raw: str, zh: str) -> str:
    if raw:
        r = raw.lower().replace(" ", "").rstrip(".")
        if r.startswith("adj"):
            return "adj."
        if r.startswith("adv"):
            return "adv."
        if r in ("v", "vt", "vi", "v/n"):
            return "v."
        if r in ("n", "n/v"):
            return "n."
    # Lightweight heuristic if POS dot was dropped by OCR
    if re.search(r"(的|地)$", zh) and not re.search(r"\bv\b", zh):
        return "adj."
    return "n."


def page_to_chapter(pdf_page: int) -> tuple | None:
    for row in CHAPTER_RANGES:
        if row[0] <= pdf_page <= row[1]:
            return row
    return None


def parse_column(lines: list[str], sc: SpellChecker) -> list[dict]:
    entries: list[dict] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i].strip()
        if not line or STOP_MARKER_RE.match(line):
            i += 1
            continue

        m = HEADWORD_RE.match(line)
        if not m:
            i += 1
            continue

        raw_cand = m.group(1).strip()
        if not raw_cand or not raw_cand[0].islower():
            i += 1
            continue

        lemma = repair_lemma(sc, raw_cand)
        if not lemma:
            i += 1
            continue

        raw_pos = ""
        zh_parts: list[str] = []
        collocations: list[str] = []
        j = i + 1
        in_colloc = False

        while j < min(n, i + 10):
            nxt = lines[j].strip()
            if not nxt:
                j += 1
                continue
            if HEADWORD_RE.match(nxt) and nxt[0].islower():
                break
            if re.match(r"^[〔\[\【（(]?\s*例\s*[〕\]\】）)]", nxt):
                break
            if re.match(r"^[〔\[\【（(]?\s*记\s*[〕\]\】）)]", nxt):
                break
            if re.match(r"^[〔\[\【（(]?\s*搭\s*[〕\]\】）)]", nxt):
                in_colloc = True
                rest = re.sub(r"^[〔\[\【（(]?\s*搭\s*[〕\]\】）)]\s*", "", nxt)
                for c in re.findall(r"[a-zA-Z][a-zA-Z\s'-]{2,32}", rest):
                    c_clean = re.sub(r"\s+", " ", c).strip()
                    if len(c_clean.split()) >= 2:
                        collocations.append(c_clean)
                j += 1
                continue

            if not in_colloc:
                # Reject example sentence translations (always end with 。！？)
                if re.search(r"[。！？]$", nxt):
                    break
                if len(re.findall(r"[a-zA-Z]{4,}", nxt)) >= 2:
                    # English example sentence line
                    break
                pm = POS_PREFIX_RE.match(nxt)
                if pm and CJK_RE.search(pm.group(2)):
                    if not raw_pos:
                        raw_pos = pm.group(1)
                    cleaned = compact_zh(pm.group(2))
                    if cleaned:
                        zh_parts.append(cleaned)
                    j += 1
                    continue
                if CJK_RE.search(nxt) and len(zh_parts) < 2:
                    cleaned = compact_zh(nxt)
                    if cleaned and not re.search(r"[。！？]", cleaned):
                        zh_parts.append(cleaned)
                        j += 1
                        continue
                if zh_parts:
                    break
            j += 1

        zh = "；".join(p for p in zh_parts if p).strip(" ；;，,")
        # Final quality gate: must have clean Chinese meaning <= 64 chars without English sentence leak
        if zh and CJK_RE.search(zh) and len(zh) <= 64 and not re.search(r"[。！？]|例|\[", zh):
            pos = normalize_pos(raw_pos, zh)
            entries.append(
                {
                    "lemma": lemma,
                    "pos": pos,
                    "coreMeaningZh": zh,
                    "collocations": collocations[:3],
                }
            )
        i = max(i + 1, j)

    return entries


def main() -> None:
    sc = SpellChecker()
    by_page: dict[int, dict[str, list[str]]] = defaultdict(dict)
    with OCR_PATH.open("r", encoding="utf-8-sig") as f:
        for raw in f:
            raw = raw.strip()
            if not raw:
                continue
            rec = json.loads(raw)
            m = re.match(r"p(\d{3})_([LRB])\.jpg", rec["file"])
            if not m:
                continue
            by_page[int(m.group(1))][m.group(2)] = rec.get("lines") or []

    seen_lemmas: set[str] = set()
    words_by_chapter: dict[str, list[dict]] = defaultdict(list)

    for pno in sorted(by_page.keys()):
        ch = page_to_chapter(pno)
        if not ch:
            continue
        chapter_id, _, _, chapter_en = ch[2], ch[3], ch[4], ch[5]
        cols = by_page[pno]
        for side in ("L", "R"):
            for item in parse_column(cols.get(side, []), sc):
                lemma = item["lemma"]
                if lemma in seen_lemmas:
                    continue
                seen_lemmas.add(lemma)
                slug = re.sub(r"[^a-z0-9]+", "_", lemma).strip("_")
                if len(slug) < 2:
                    continue
                words_by_chapter[chapter_id].append(
                    {
                        "id": f"w_{slug}",
                        "lemma": lemma,
                        "phoneticUK": "",
                        "pos": item["pos"],
                        "coreMeaningZh": item["coreMeaningZh"],
                        "englishCue": f"IELTS {chapter_en} core term ({item['pos']}) — recall its meaning in context.",
                        "ieltsSynonyms": [],
                        "collocations": item["collocations"],
                        "bandLevel": 6.5,
                        "chapterId": chapter_id,
                    }
                )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    all_words = []
    chapters_meta = []
    for row in CHAPTER_RANGES:
        cid = row[2]
        wlist = words_by_chapter.get(cid, [])
        all_words.extend(wlist)
        chapters_meta.append(
            {
                "id": cid,
                "order": row[3],
                "titleZh": row[4],
                "titleEn": row[5],
                "subtitleGenre": row[6],
                "coverSceneKey": f"ch{row[3]:02d}_cover",
                "recommendedGenres": row[7],
                "themeAccent": row[8],
                "playable": True,
            }
        )
        print(f"  Ch.{row[3]:02d} {row[4]} ({cid}): {len(wlist)} clean words")

    out_vocab = OUT_DIR / "vocab_22_clean.json"
    out_vocab.write_text(json.dumps(all_words, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT_DIR / "chapters_22.json").write_text(
        json.dumps(chapters_meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"TOTAL CLEAN VERIFIED WORDS: {len(all_words)} -> {out_vocab}")


if __name__ == "__main__":
    main()
