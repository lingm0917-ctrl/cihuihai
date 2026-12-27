from __future__ import annotations

import re
from collections import deque
from dataclasses import dataclass
from typing import Any

TOKEN_REGEX = re.compile(r"\{\{v:([a-zA-Z0-9_-]+)(?:\|([^}]+))?\}\}")
PLAIN_EN_WORD_RE = re.compile(r"\b[A-Za-z]{2,}\b")
CJK_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")


def _check_bilingual_mixed(text: str, label: str, errors: list[str]) -> None:
    """Reject bilingualMixed prose that dumps untranslated English sentences outside {{v:...}}."""
    if not text:
        return
    outside = TOKEN_REGEX.sub(" ", text).strip()
    en_words = PLAIN_EN_WORD_RE.findall(outside)
    cjk_chars = CJK_CHAR_RE.findall(outside)
    # Allow up to 2 short proper nouns / abbreviations (e.g. Lily, UK, AI), reject full English clauses
    if len(en_words) >= 4 or (len(en_words) >= 2 and len(cjk_chars) < 2):
        errors.append(
            f'{label}.bilingualMixed contains untranslated plain English ({", ".join(en_words[:5])}) '
            "outside {{v:...}} tokens; rewrite surrounding prose strictly in natural Chinese keeping ONLY {{v:id|word}} in English."
        )


@dataclass
class ValidationResult:
    valid: bool
    errors: list[str]
    warnings: list[str]


def extract_word_ids(text: str) -> set[str]:
    return {m.group(1) for m in TOKEN_REGEX.finditer(text or "")}


def validate_episode_script(
    script: dict[str, Any],
    valid_word_ids: set[str] | None = None,
    valid_scene_keys: set[str] | None = None,
) -> ValidationResult:
    errors: list[str] = []
    warnings: list[str] = []

    if not isinstance(script, dict):
        return ValidationResult(False, ["Script must be a JSON object."], [])

    if script.get("schemaVersion") != "1.0":
        errors.append(f"Unsupported schemaVersion: {script.get('schemaVersion')}")
    if not str(script.get("id", "")).strip():
        errors.append("Episode id is required.")
    if not str(script.get("title", "")).strip():
        errors.append("Episode title is required.")

    nodes = script.get("nodes")
    if not isinstance(nodes, dict) or not nodes:
        return ValidationResult(False, [*errors, "Episode nodes map is missing."], warnings)

    entry_id = script.get("entryNodeId")
    if not entry_id or entry_id not in nodes:
        errors.append(f'entryNodeId "{entry_id}" does not exist in nodes.')

    mentioned_words: set[str] = set()
    scene_keys_used: set[str] = set()
    ending_count = 0
    choice_count = 0

    for node_id, node in nodes.items():
        if not isinstance(node, dict):
            errors.append(f'Node "{node_id}" must be an object.')
            continue
        if node.get("id") != node_id:
            errors.append(f'Node key "{node_id}" does not match node.id "{node.get("id")}".')

        ntype = node.get("type")
        if ntype == "narration":
            beats = node.get("beats")
            if not isinstance(beats, list) or not beats:
                errors.append(f'NarrationNode "{node_id}" must have at least one beat.')
            else:
                for beat in beats:
                    txt = beat.get("text") if isinstance(beat, dict) else None
                    if not isinstance(txt, dict) or not txt.get("bilingualMixed") or not txt.get("englishFull"):
                        errors.append(f'Beat in "{node_id}" must include bilingualMixed and englishFull.')
                    else:
                        mentioned_words |= extract_word_ids(txt["bilingualMixed"])
                        mentioned_words |= extract_word_ids(txt["englishFull"])
                        _check_bilingual_mixed(txt["bilingualMixed"], f'Beat "{beat.get("id", "")}" in "{node_id}"', errors)
                    if isinstance(beat, dict) and beat.get("sceneKey"):
                        scene_keys_used.add(beat["sceneKey"])
            nxt = node.get("nextNodeId")
            if not nxt or nxt not in nodes:
                errors.append(f'NarrationNode "{node_id}" points to missing nextNodeId "{nxt}".')

        elif ntype == "choice":
            choice_count += 1
            if node.get("sceneKey"):
                scene_keys_used.add(node["sceneKey"])
            prompt = node.get("prompt")
            if isinstance(prompt, dict):
                mentioned_words |= extract_word_ids(prompt.get("bilingualMixed", ""))
                mentioned_words |= extract_word_ids(prompt.get("englishFull", ""))
                _check_bilingual_mixed(prompt.get("bilingualMixed", ""), f'Choice prompt in "{node_id}"', errors)
            options = node.get("options")
            if not isinstance(options, list) or len(options) < 2:
                errors.append(f'ChoiceNode "{node_id}" must have at least 2 options.')
            else:
                if not any(isinstance(o, dict) and o.get("outcome") == "optimal" for o in options):
                    errors.append(f'ChoiceNode "{node_id}" must have at least one "optimal" option.')
                for opt in options:
                    if not isinstance(opt, dict):
                        continue
                    nxt = opt.get("nextNodeId")
                    if not nxt or nxt not in nodes:
                        errors.append(
                            f'ChoiceOption "{opt.get("id")}" in "{node_id}" points to missing nextNodeId "{nxt}".'
                        )
                    if opt.get("linkedWordId"):
                        mentioned_words.add(opt["linkedWordId"])
                    fb = opt.get("feedback")
                    if isinstance(fb, dict):
                        mentioned_words |= extract_word_ids(fb.get("bilingualMixed", ""))
                        mentioned_words |= extract_word_ids(fb.get("englishFull", ""))
                        _check_bilingual_mixed(fb.get("bilingualMixed", ""), f'Option feedback in "{node_id}"', errors)

        elif ntype == "ending":
            ending_count += 1
            if node.get("sceneKey"):
                scene_keys_used.add(node["sceneKey"])
            ep = node.get("epilogue")
            if not isinstance(ep, dict) or not ep.get("bilingualMixed") or not ep.get("englishFull"):
                errors.append(f'EndingNode "{node_id}" must include bilingualMixed and englishFull epilogue.')
            else:
                mentioned_words |= extract_word_ids(ep["bilingualMixed"])
                mentioned_words |= extract_word_ids(ep["englishFull"])
                _check_bilingual_mixed(ep["bilingualMixed"], f'Ending epilogue in "{node_id}"', errors)
        else:
            errors.append(f'Unknown node type "{ntype}" at "{node_id}".')

    if ending_count == 0:
        errors.append("Episode must contain at least one EndingNode.")
    if choice_count == 0:
        warnings.append("Episode has no ChoiceNode.")

    if entry_id and entry_id in nodes:
        reachable = _collect_reachable(entry_id, nodes)
        if not any(nodes[nid].get("type") == "ending" for nid in reachable):
            errors.append("No EndingNode is reachable from entryNodeId.")
        can_reach_ending = _compute_reaching_ending(nodes)
        for nid in reachable:
            if nid not in can_reach_ending:
                errors.append(f'Reachable node "{nid}" cannot reach any EndingNode (deadlock cycle).')

    target_words = script.get("targetWordIds") or []
    missing = [w for w in target_words if w not in mentioned_words]
    if missing:
        warnings.append(f"Target words missing {{v:...}} anchors: {', '.join(missing)}")

    if valid_word_ids is not None:
        for wid in mentioned_words:
            if wid not in valid_word_ids:
                warnings.append(f'Unknown wordId "{wid}" referenced in script.')

    if valid_scene_keys is not None:
        for sk in scene_keys_used:
            if sk not in valid_scene_keys:
                warnings.append(f'SceneKey "{sk}" not in asset manifest (will fallback).')

    return ValidationResult(valid=len(errors) == 0, errors=errors, warnings=warnings)


def _collect_reachable(entry_id: str, nodes: dict[str, Any]) -> set[str]:
    visited: set[str] = set()
    q: deque[str] = deque([entry_id])
    while q:
        nid = q.popleft()
        if nid in visited or nid not in nodes:
            continue
        visited.add(nid)
        node = nodes[nid]
        if node.get("type") == "narration" and node.get("nextNodeId"):
            q.append(node["nextNodeId"])
        elif node.get("type") == "choice":
            for opt in node.get("options") or []:
                if isinstance(opt, dict) and opt.get("nextNodeId"):
                    q.append(opt["nextNodeId"])
    return visited


def _compute_reaching_ending(nodes: dict[str, Any]) -> set[str]:
    can_reach = {nid for nid, n in nodes.items() if isinstance(n, dict) and n.get("type") == "ending"}
    changed = True
    while changed:
        changed = False
        for nid, node in nodes.items():
            if nid in can_reach or not isinstance(node, dict):
                continue
            if node.get("type") == "narration" and node.get("nextNodeId") in can_reach:
                can_reach.add(nid)
                changed = True
            elif node.get("type") == "choice":
                opts = node.get("options") or []
                if any(isinstance(o, dict) and o.get("nextNodeId") in can_reach for o in opts):
                    can_reach.add(nid)
                    changed = True
    return can_reach
