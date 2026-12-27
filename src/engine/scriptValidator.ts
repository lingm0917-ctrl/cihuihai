import type { ChoiceNode, EpisodeScript, StoryNode } from "../domain/story";
import { extractWordIds } from "./markupParser";

export interface ScriptValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Deterministic validation gate for both built-in and AI-generated EpisodeScripts.
 * Ensures schema completeness, valid node transitions, graph reachability to an ending,
 * anti-deadlock protection, and target vocabulary coverage.
 */
export function validateEpisodeScript(
  script: EpisodeScript,
  options?: {
    validWordIds?: Set<string>;
    validSceneKeys?: Set<string>;
  }
): ScriptValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!script || typeof script !== "object") {
    return { valid: false, errors: ["Script must be a non-null object."], warnings };
  }

  if (script.schemaVersion !== "1.0") {
    errors.push(`Unsupported schemaVersion: ${String(script.schemaVersion)}`);
  }
  if (!script.id?.trim()) errors.push("Episode id is required.");
  if (!script.title?.trim()) errors.push("Episode title is required.");
  if (!script.nodes || typeof script.nodes !== "object") {
    return { valid: false, errors: [...errors, "Episode nodes map is missing."], warnings };
  }

  const nodeIds = Object.keys(script.nodes);
  if (!script.entryNodeId || !script.nodes[script.entryNodeId]) {
    errors.push(`entryNodeId "${script.entryNodeId}" does not exist in nodes.`);
  }

  const mentionedWords = new Set<string>();
  const sceneKeysUsed = new Set<string>();
  let endingCount = 0;
  let choiceCount = 0;

  for (const nodeId of nodeIds) {
    const node: StoryNode = script.nodes[nodeId];
    if (node.id !== nodeId) {
      errors.push(`Node key "${nodeId}" does not match node.id "${node.id}".`);
    }

    if (node.type === "narration") {
      if (!Array.isArray(node.beats) || node.beats.length === 0) {
        errors.push(`NarrationNode "${nodeId}" must have at least one beat.`);
      } else {
        for (const beat of node.beats) {
          if (!beat.text?.bilingualMixed?.trim() || !beat.text?.englishFull?.trim()) {
            errors.push(`Beat "${beat.id}" in "${nodeId}" must include both bilingualMixed and englishFull.`);
          } else {
            extractWordIds(beat.text.bilingualMixed).forEach((id) => mentionedWords.add(id));
            extractWordIds(beat.text.englishFull).forEach((id) => mentionedWords.add(id));
          }
          if (beat.sceneKey) sceneKeysUsed.add(beat.sceneKey);
        }
      }
      if (!node.nextNodeId || !script.nodes[node.nextNodeId]) {
        errors.push(`NarrationNode "${nodeId}" points to missing nextNodeId "${node.nextNodeId}".`);
      }
    } else if (node.type === "choice") {
      choiceCount += 1;
      validateChoiceNode(node, script.nodes, errors, mentionedWords, sceneKeysUsed);
    } else if (node.type === "ending") {
      endingCount += 1;
      if (node.sceneKey) sceneKeysUsed.add(node.sceneKey);
      if (!node.epilogue?.bilingualMixed?.trim() || !node.epilogue?.englishFull?.trim()) {
        errors.push(`EndingNode "${nodeId}" must include bilingualMixed and englishFull epilogue.`);
      } else {
        extractWordIds(node.epilogue.bilingualMixed).forEach((id) => mentionedWords.add(id));
        extractWordIds(node.epilogue.englishFull).forEach((id) => mentionedWords.add(id));
      }
    } else {
      errors.push(`Unknown node type at "${nodeId}".`);
    }
  }

  if (endingCount === 0) {
    errors.push("Episode must contain at least one EndingNode.");
  }
  if (choiceCount === 0) {
    warnings.push("Episode has no ChoiceNode; RPG interaction will be missing.");
  }

  // Reachability & termination check from entryNodeId
  if (script.entryNodeId && script.nodes[script.entryNodeId]) {
    const reachable = collectReachableNodes(script.entryNodeId, script.nodes);
    const endingReachable = Array.from(reachable).some(
      (id) => script.nodes[id]?.type === "ending"
    );
    if (!endingReachable) {
      errors.push("No EndingNode is reachable from entryNodeId (possible cycle or broken path).");
    }

    // Ensure every reachable node can still reach an ending (no trap dead-end cycles)
    const canReachEnding = computeNodesReachingEnding(script.nodes);
    for (const id of reachable) {
      if (!canReachEnding.has(id)) {
        errors.push(`Reachable node "${id}" cannot reach any EndingNode (deadlock cycle).`);
      }
    }
  }

  // Target word coverage check
  const missingTargets = (script.targetWordIds ?? []).filter((id) => !mentionedWords.has(id));
  if (missingTargets.length > 0) {
    warnings.push(`Target words not anchored with {{v:...}}: ${missingTargets.join(", ")}`);
  }

  if (options?.validWordIds) {
    for (const wordId of mentionedWords) {
      if (!options.validWordIds.has(wordId)) {
        warnings.push(`Referenced wordId "${wordId}" is not in the loaded vocabulary bank.`);
      }
    }
  }

  if (options?.validSceneKeys) {
    for (const key of sceneKeysUsed) {
      if (!options.validSceneKeys.has(key)) {
        warnings.push(`Scene key "${key}" is not in assetManifest (will use fallback).`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

function validateChoiceNode(
  node: ChoiceNode,
  nodes: Record<string, StoryNode>,
  errors: string[],
  mentionedWords: Set<string>,
  sceneKeysUsed: Set<string>
): void {
  if (node.sceneKey) sceneKeysUsed.add(node.sceneKey);
  if (node.prompt?.bilingualMixed) {
    extractWordIds(node.prompt.bilingualMixed).forEach((id) => mentionedWords.add(id));
  }
  if (node.prompt?.englishFull) {
    extractWordIds(node.prompt.englishFull).forEach((id) => mentionedWords.add(id));
  }
  if (!Array.isArray(node.options) || node.options.length < 2) {
    errors.push(`ChoiceNode "${node.id}" must have at least 2 options.`);
    return;
  }

  const hasOptimal = node.options.some((o) => o.outcome === "optimal");
  if (!hasOptimal) {
    errors.push(`ChoiceNode "${node.id}" must have at least one "optimal" option.`);
  }

  for (const opt of node.options) {
    if (!opt.nextNodeId || !nodes[opt.nextNodeId]) {
      errors.push(`ChoiceOption "${opt.id}" in "${node.id}" points to missing nextNodeId "${opt.nextNodeId}".`);
    }
    if (opt.linkedWordId) mentionedWords.add(opt.linkedWordId);
    if (opt.feedback?.bilingualMixed) {
      extractWordIds(opt.feedback.bilingualMixed).forEach((id) => mentionedWords.add(id));
    }
    if (opt.feedback?.englishFull) {
      extractWordIds(opt.feedback.englishFull).forEach((id) => mentionedWords.add(id));
    }
  }
}

function collectReachableNodes(
  entryId: string,
  nodes: Record<string, StoryNode>
): Set<string> {
  const visited = new Set<string>();
  const queue = [entryId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    const node = nodes[id];
    if (!node) continue;
    visited.add(id);

    if (node.type === "narration" && node.nextNodeId) {
      queue.push(node.nextNodeId);
    } else if (node.type === "choice") {
      for (const opt of node.options) {
        if (opt.nextNodeId) queue.push(opt.nextNodeId);
      }
    }
  }
  return visited;
}

function computeNodesReachingEnding(nodes: Record<string, StoryNode>): Set<string> {
  const canReach = new Set<string>();
  const allIds = Object.keys(nodes);
  for (const id of allIds) {
    if (nodes[id].type === "ending") canReach.add(id);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of allIds) {
      if (canReach.has(id)) continue;
      const node = nodes[id];
      if (node.type === "narration" && canReach.has(node.nextNodeId)) {
        canReach.add(id);
        changed = true;
      } else if (
        node.type === "choice" &&
        node.options.some((opt) => canReach.has(opt.nextNodeId))
      ) {
        canReach.add(id);
        changed = true;
      }
    }
  }
  return canReach;
}
