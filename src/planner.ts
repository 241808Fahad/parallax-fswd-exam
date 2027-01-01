import { ScoreData, analyseSaltWall } from "./geometry";
import {
  ChoreographyState,
  simulateOutcome,
  enumerateGeometricallyPossibleTargets,
} from "./choreography";

export type CostPair = [number, number]; // [energy, loss]

export interface LightingModel {
  version: string;
  w: number[];
}

export interface PolicyNode {
  id: string;
  tick: number;
  cells: number[];
  faultUsed: boolean;
  target: number[] | null;
  value: CostPair;
  successors: Record<string, string>; // outcome -> next node id or "CLOSING"
}

export interface PlanResult {
  feasible: boolean;
  value: CostPair | null;
  uninterruptedCost: CostPair | null;
  worstBranch: Array<{
    tick: number;
    target: number[];
    outcome: number;
    cells: number[];
  }>;
  selectedTarget: number[] | null;
  statesExplored: number;
  elapsedMs: number;
  peakMemoryBytes: number;
  scoreTitle: string;
  modelVersion: string;
  nodes: Record<string, PolicyNode>;
  rootId: string;
}

export interface CueEdit {
  beat: number;
  screen: 0 | 1 | 2;
  pixel: number;
}

function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5);
}

export function comparePairs(a: CostPair, b: CostPair): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  return a[1] - b[1];
}

function addPairs(a: CostPair, b: CostPair): CostPair {
  return [a[0] + b[0], a[1] + b[1]];
}

function compareTargetsLex(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

export function predictVisibility(
  contrast: number,
  focus: number,
  haze: number,
  model: LightingModel,
): number {
  const x = [1, contrast / 100, focus / 100, haze / 25];
  const z = x.reduce((acc, v, i) => acc + v * model.w[i], 0);
  return 1 / (1 + Math.exp(-z));
}

export function computeStepCost(
  state: ChoreographyState,
  target: number[],
  realisedCells: number[],
  score: ScoreData,
  model: LightingModel,
): CostPair {
  let energy = 0;
  let actuallyMoved = 0;
  for (let i = 0; i < target.length; i++) {
    const diff = Math.abs(target[i] - state.cells[i]);
    if (diff > 0) {
      energy += diff === 9 ? 2 : 1;
    }
    if (realisedCells[i] !== state.cells[i]) {
      actuallyMoved++;
    }
  }
  const wall = analyseSaltWall(state.cells, realisedCells, score.seal);
  const contrast = 20 * wall.fresh.length;
  const focus = 100 - 20 * actuallyMoved;
  const haze = score.haze[state.tick];
  const p = predictVisibility(contrast, focus, haze, model);
  const loss = roundHalfUp(1000 * (1 - p));
  return [energy, loss];
}

function stateKey(s: ChoreographyState): string {
  return `${s.tick}:${s.faultUsed ? 1 : 0}:${s.cells.join(",")}`;
}

export function solveExactPolicy(
  initialState: ChoreographyState,
  score: ScoreData,
  model: LightingModel,
): PlanResult {
  const startMs = Date.now();
  const memo = new Map<string, CostPair | null>();
  const bestChoice = new Map<
    string,
    {
      target: number[];
      value: CostPair;
      successors: Record<string, ChoreographyState | null>;
    }
  >();
  let statesExplored = 0;

  function solve(s: ChoreographyState): CostPair | null {
    if (s.tick === score.haze.length) {
      return s.cells.every((c, i) => c === score.home[i]) ? [0, 0] : null;
    }
    const key = stateKey(s);
    if (memo.has(key)) return memo.get(key)!;
    statesExplored++;

    const candidates = enumerateGeometricallyPossibleTargets(s, score);
    let bestVal: CostPair | null = null;
    let bestTarget: number[] | null = null;
    let bestSucc: Record<string, ChoreographyState | null> = {};

    for (const target of candidates) {
      const moving = target
        .map((v, i) => (v !== s.cells[i] ? i : -1))
        .filter((i) => i >= 0);
      const outcomes = s.faultUsed ? [-1] : [-1, ...moving];

      let worstVal: CostPair | null = null;
      let validAll = true;
      const succ: Record<string, ChoreographyState | null> = {};

      for (const outcome of outcomes) {
        const sim = simulateOutcome(s, target, outcome, score);
        if (!sim.allowed || !sim.nextState) {
          validAll = false;
          break;
        }
        const tail = solve(sim.nextState);
        if (!tail) {
          validAll = false;
          break;
        }
        const step = computeStepCost(
          s,
          target,
          sim.realisedCells,
          score,
          model,
        );
        const total = addPairs(step, tail);
        if (!worstVal || comparePairs(total, worstVal) > 0) {
          worstVal = total;
        }
        succ[String(outcome)] =
          sim.nextState.tick === score.haze.length ? null : sim.nextState;
      }

      if (!validAll || !worstVal) continue;

      if (
        !bestVal ||
        comparePairs(worstVal, bestVal) < 0 ||
        (comparePairs(worstVal, bestVal) === 0 &&
          compareTargetsLex(target, bestTarget!) < 0)
      ) {
        bestVal = worstVal;
        bestTarget = target;
        bestSucc = succ;
      }
    }

    memo.set(key, bestVal);
    if (bestVal && bestTarget) {
      bestChoice.set(key, {
        target: bestTarget,
        value: bestVal,
        successors: bestSucc,
      });
    }
    return bestVal;
  }

  const rootVal = solve(initialState);
  const rootId = stateKey(initialState);
  const nodes: Record<string, PolicyNode> = {};

  if (rootVal) {
    const queue: ChoreographyState[] = [initialState];
    const visited = new Set<string>([rootId]);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const k = stateKey(curr);
      const choice = bestChoice.get(k);
      if (!choice) continue;
      const succIds: Record<string, string> = {};
      for (const [outcome, nextState] of Object.entries(choice.successors)) {
        if (!nextState) {
          succIds[outcome] = "CLOSING";
        } else {
          const nk = stateKey(nextState);
          succIds[outcome] = nk;
          if (!visited.has(nk)) {
            visited.add(nk);
            queue.push(nextState);
          }
        }
      }
      nodes[k] = {
        id: k,
        tick: curr.tick,
        cells: curr.cells,
        faultUsed: curr.faultUsed,
        target: choice.target,
        value: choice.value,
        successors: succIds,
      };
    }
  }

  let uninterruptedCost: CostPair | null = null;
  const worstBranch: Array<{
    tick: number;
    target: number[];
    outcome: number;
    cells: number[];
  }> = [];

  if (rootVal) {
    // Follow uninterrupted (-1) branch for comparison
    let currId: string | undefined = rootId;
    let totalE = 0;
    let totalL = 0;
    while (currId && currId !== "CLOSING") {
      const node: PolicyNode | undefined = nodes[currId];
      if (!node || !node.target) break;
      const step = computeStepCost(
        { tick: node.tick, cells: node.cells, faultUsed: node.faultUsed },
        node.target,
        node.target,
        score,
        model,
      );
      totalE += step[0];
      totalL += step[1];
      currId = node.successors["-1"];
    }
    uninterruptedCost = [totalE, totalL];

    // Reconstruct a path attaining the worst guaranteed pair
    currId = rootId;
    while (currId && currId !== "CLOSING") {
      const node: PolicyNode | undefined = nodes[currId];
      if (!node || !node.target) break;
      let chosenOutcome = "-1";
      let chosenTotal: CostPair | null = null;
      for (const [outcome, succId] of Object.entries(node.successors)) {
        const outIdx = Number(outcome);
        const realised = node.target.map((v, i) =>
          i === outIdx ? node.cells[i] : v,
        );
        const step = computeStepCost(
          { tick: node.tick, cells: node.cells, faultUsed: node.faultUsed },
          node.target,
          realised,
          score,
          model,
        );
        const tail: CostPair =
          succId === "CLOSING" ? [0, 0] : (nodes[succId]?.value ?? [0, 0]);
        const total = addPairs(step, tail);
        if (!chosenTotal || comparePairs(total, chosenTotal) > 0) {
          chosenTotal = total;
          chosenOutcome = outcome;
        }
      }
      const outIdx = Number(chosenOutcome);
      const realised = node.target.map((v, i) =>
        i === outIdx ? node.cells[i] : v,
      );
      worstBranch.push({
        tick: node.tick + 1,
        target: node.target,
        outcome: outIdx,
        cells: realised,
      });
      currId = node.successors[chosenOutcome];
    }
  }

  return {
    feasible: rootVal !== null,
    value: rootVal,
    uninterruptedCost,
    worstBranch,
    selectedTarget: rootVal ? (nodes[rootId]?.target ?? null) : null,
    statesExplored,
    elapsedMs: Date.now() - startMs,
    peakMemoryBytes: process.memoryUsage().rss,
    scoreTitle: score.title,
    modelVersion: model.version,
    nodes,
    rootId,
  };
}

/**
 * Apply a set of single-pixel cue edits to a copy of the score.
 */
export function applyCueEdits(score: ScoreData, edits: CueEdit[]): ScoreData {
  const copy: ScoreData = JSON.parse(JSON.stringify(score));
  for (const edit of edits) {
    const cue = copy.cues.find((c) => c.tick === edit.beat);
    if (!cue) continue;
    const mask = cue.masks[edit.screen];
    const idx = mask.indexOf(edit.pixel);
    if (idx >= 0) {
      mask.splice(idx, 1);
    } else {
      mask.push(edit.pixel);
      mask.sort((a, b) => a - b);
    }
  }
  return copy;
}

/**
 * Search for the minimum-size cue edit list (up to maxEdits) in lexicographic
 * order of (beat, screen, pixel) that admits a guaranteed policy.
 */
export function findMinimumCueEdits(
  score: ScoreData,
  model: LightingModel,
  maxEdits = 1,
): { edits: CueEdit[]; revisedScore: ScoreData; plan: PlanResult } | null {
  const init: ChoreographyState = {
    tick: 0,
    cells: score.home,
    faultUsed: false,
  };
  const basePlan = solveExactPolicy(init, score, model);
  if (basePlan.feasible) {
    return { edits: [], revisedScore: score, plan: basePlan };
  }

  const allEdits: CueEdit[] = [];
  const limits = [5, 5, 8];
  for (const cue of score.cues) {
    for (const screen of [0, 1, 2] as const) {
      for (let pixel = 0; pixel <= limits[screen]; pixel++) {
        allEdits.push({ beat: cue.tick, screen, pixel });
      }
    }
  }

  for (let size = 1; size <= maxEdits; size++) {
    const combo: CueEdit[] = [];
    function searchCombos(start: number): {
      edits: CueEdit[];
      revisedScore: ScoreData;
      plan: PlanResult;
    } | null {
      if (combo.length === size) {
        const revised = applyCueEdits(score, combo);
        const plan = solveExactPolicy(init, revised, model);
        if (plan.feasible) {
          return { edits: [...combo], revisedScore: revised, plan };
        }
        return null;
      }
      for (let i = start; i < allEdits.length; i++) {
        combo.push(allEdits[i]);
        const found = searchCombos(i + 1);
        combo.pop();
        if (found) return found;
      }
      return null;
    }
    const found = searchCombos(0);
    if (found) return found;
  }

  return null;
}

/**
 * Create the Matinee Dispute variant of The Twins (move first cue from beat 2 to beat 1).
 */
export function createMatineeDisputeScore(score: ScoreData): ScoreData {
  const copy: ScoreData = JSON.parse(JSON.stringify(score));
  if (copy.cues.length > 0 && copy.cues[0].tick === 2) {
    copy.title = copy.title + " (Matinee Dispute)";
    copy.cues[0].tick = 1;
  }
  return copy;
}
