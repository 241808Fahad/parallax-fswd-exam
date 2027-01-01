import {
  ScoreData,
  CUBE_LABELS,
  cellToCoord,
  projectPose,
  analyseSaltWall,
  enumeratePlacements,
} from "./geometry";

export interface ChoreographyState {
  tick: number;
  cells: number[];
  faultUsed: boolean;
}

export interface PreviewResult {
  allowed: boolean;
  reason?: string;
  proposedCells: number[];
  realisedCells: number[];
  movingLabels: string[];
  projections: [number[], number[], number[], number[]];
  visibleWall: number[];
  wallBreach: boolean;
  cueDifferences: number[][];
  nextState?: ChoreographyState;
}

function manhattan(a: number, b: number): number {
  const [x1, y1, z1] = cellToCoord(a);
  const [x2, y2, z2] = cellToCoord(b);
  return Math.abs(x1 - x2) + Math.abs(y1 - y2) + Math.abs(z1 - z2);
}

/**
 * Check if two unit-step straight-line trajectories collide at any t in [0, 1].
 * Since moves are at most 1 unit along one axis, checking t = 0.5 and t = 1
 * (plus t = 0) is exact for coincidence of centres.
 */
function trajectoriesCollide(
  startA: number,
  endA: number,
  startB: number,
  endB: number,
): boolean {
  if (endA === endB) return true;
  if (startA === endB && startB === endA) return true;
  const [ax0, ay0, az0] = cellToCoord(startA);
  const [ax1, ay1, az1] = cellToCoord(endA);
  const [bx0, by0, bz0] = cellToCoord(startB);
  const [bx1, by1, bz1] = cellToCoord(endB);
  // Check t = 0.5 (midpoints)
  if (
    ax0 + ax1 === bx0 + bx1 &&
    ay0 + ay1 === by0 + by1 &&
    az0 + az1 === bz0 + bz1
  ) {
    return true;
  }
  return false;
}

/**
 * Validate a target array geometrically and simulate a specific outcome (-1 or moving cube index).
 */
export function simulateOutcome(
  state: ChoreographyState,
  target: number[],
  outcome: number,
  score: ScoreData,
): PreviewResult {
  const n = state.cells.length;
  const fail = (reason: string, realised = state.cells): PreviewResult => {
    const wall = analyseSaltWall(state.cells, realised, score.seal);
    return {
      allowed: false,
      reason,
      proposedCells: target,
      realisedCells: realised,
      movingLabels: [],
      projections: projectPose(realised),
      visibleWall: wall.visibleImage,
      wallBreach: wall.breach,
      cueDifferences: [],
    };
  };

  if (state.tick >= score.haze.length) {
    return fail("Performance has already reached the closing beat.");
  }
  if (!Array.isArray(target) || target.length !== n) {
    return fail("Target length must match number of cubes.");
  }

  const blockedSet = new Set(score.blocked);
  const targetSet = new Set<number>();
  const moving: number[] = [];

  for (let i = 0; i < n; i++) {
    const t = target[i];
    if (!Number.isInteger(t) || t < 0 || t > 17) {
      return fail(
        `Target cell ${t} for cube ${CUBE_LABELS[i]} is out of bounds.`,
      );
    }
    if (blockedSet.has(t)) {
      return fail(`Target cell ${t} for cube ${CUBE_LABELS[i]} is blocked.`);
    }
    if (targetSet.has(t)) {
      return fail(`Duplicate destination cell ${t} in target.`);
    }
    targetSet.add(t);

    if (t !== state.cells[i]) {
      if (manhattan(state.cells[i], t) !== 1) {
        return fail(
          `Cube ${CUBE_LABELS[i]} move ${state.cells[i]}->${t} is not a single unit step.`,
        );
      }
      moving.push(i);
    }
  }

  if (moving.length > 2) {
    return fail("At most two cubes may be instructed to move in one beat.");
  }

  if (outcome !== -1) {
    if (state.faultUsed) {
      return fail("Stall allowance has already been used.");
    }
    if (!moving.includes(outcome)) {
      return fail(
        `Outcome ${outcome} cannot stall because cube ${CUBE_LABELS[outcome] ?? outcome} is not moving.`,
      );
    }
  }

  const realised = target.map((v, i) => (i === outcome ? state.cells[i] : v));

  // Check collisions on realised trajectories
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (
        trajectoriesCollide(
          state.cells[i],
          realised[i],
          state.cells[j],
          realised[j],
        )
      ) {
        return fail(
          `Collision between ${CUBE_LABELS[i]} and ${CUBE_LABELS[j]} under outcome ${outcome}.`,
          realised,
        );
      }
    }
  }

  // Check Salt Wall breach
  const wall = analyseSaltWall(state.cells, realised, score.seal);
  if (wall.breach) {
    return fail("Salt wall seal breach occurred.", realised);
  }

  const nextTick = state.tick + 1;
  const projections = projectPose(realised);
  const cue = score.cues.find((c) => c.tick === nextTick);
  const cueDifferences = cue
    ? cue.masks.map((req, idx) =>
        req.filter((px) => !projections[idx].includes(px)),
      )
    : [];

  if (cue) {
    const exactMatch = cue.masks.every(
      (req, idx) =>
        req.length === projections[idx].length &&
        req.every((px) => projections[idx].includes(px)),
    );
    if (!exactMatch) {
      return {
        allowed: false,
        reason: `Cue mismatch at beat ${nextTick}.`,
        proposedCells: target,
        realisedCells: realised,
        movingLabels: moving.map((i) => CUBE_LABELS[i]),
        projections,
        visibleWall: wall.visibleImage,
        wallBreach: false,
        cueDifferences,
      };
    }
  }

  if (nextTick === score.haze.length) {
    const atHome = realised.every((c, i) => c === score.home[i]);
    if (!atHome) {
      return {
        allowed: false,
        reason: "Cubes did not return to their home cells at closing beat H.",
        proposedCells: target,
        realisedCells: realised,
        movingLabels: moving.map((i) => CUBE_LABELS[i]),
        projections,
        visibleWall: wall.visibleImage,
        wallBreach: false,
        cueDifferences,
      };
    }
  }

  return {
    allowed: true,
    proposedCells: target,
    realisedCells: realised,
    movingLabels: moving.map((i) => CUBE_LABELS[i]),
    projections,
    visibleWall: wall.visibleImage,
    wallBreach: false,
    cueDifferences,
    nextState: {
      tick: nextTick,
      cells: realised,
      faultUsed: state.faultUsed || outcome >= 0,
    },
  };
}

/**
 * Enumerate all geometrically possible targets (under full execution) from a state.
 */
export function enumerateGeometricallyPossibleTargets(
  state: ChoreographyState,
  score: ScoreData,
): number[][] {
  const out: number[][] = [];
  const n = state.cells.length;
  const blockedSet = new Set(score.blocked);

  function visit(idx: number, current: number[], moves: number) {
    if (idx === n) {
      const res = simulateOutcome(state, current, -1, score);
      if (res.allowed) out.push(current);
      return;
    }
    const c = state.cells[idx];
    const [x, y, z] = cellToCoord(c);
    const deltas = moves === 2 ? [0] : [0, -1, 1, -3, 3, -9, 9];
    for (const d of deltas) {
      const next = c + d;
      if (next < 0 || next > 17 || blockedSet.has(next)) continue;
      if (d !== 0) {
        const [nx, ny, nz] = cellToCoord(next);
        if (Math.abs(nx - x) + Math.abs(ny - y) + Math.abs(nz - z) !== 1) {
          continue;
        }
      }
      visit(idx + 1, [...current, next], moves + (d !== 0 ? 1 : 0));
    }
  }

  visit(0, [], 0);
  out.sort((a, b) => {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
  });
  return out;
}

/**
 * Compute guaranteed continuation feasibility and admissible instructions for a state.
 */
export function computeGuaranteedAdmissible(
  initialState: ChoreographyState,
  score: ScoreData,
): {
  geometricallyPossibleCount: number;
  guaranteedAdmissibleCount: number;
  admissibleTargets: number[][];
} {
  const memo = new Map<string, boolean>();

  function canGuarantee(s: ChoreographyState): boolean {
    if (s.tick === score.haze.length) {
      return s.cells.every((c, i) => c === score.home[i]);
    }
    const key = `${s.tick}:${s.faultUsed ? 1 : 0}:${s.cells.join(",")}`;
    if (memo.has(key)) return memo.get(key)!;

    const candidates = enumerateGeometricallyPossibleTargets(s, score);
    let ok = false;
    for (const target of candidates) {
      if (isTargetAdmissible(s, target)) {
        ok = true;
        break;
      }
    }
    memo.set(key, ok);
    return ok;
  }

  function isTargetAdmissible(s: ChoreographyState, target: number[]): boolean {
    const moving = target
      .map((v, i) => (v !== s.cells[i] ? i : -1))
      .filter((i) => i >= 0);
    const outcomes = s.faultUsed ? [-1] : [-1, ...moving];
    for (const outcome of outcomes) {
      const sim = simulateOutcome(s, target, outcome, score);
      if (!sim.allowed || !sim.nextState || !canGuarantee(sim.nextState)) {
        return false;
      }
    }
    return true;
  }

  const possible = enumerateGeometricallyPossibleTargets(initialState, score);
  const admissible = possible.filter((t) =>
    isTargetAdmissible(initialState, t),
  );

  return {
    geometricallyPossibleCount: possible.length,
    guaranteedAdmissibleCount: admissible.length,
    admissibleTargets: admissible,
  };
}

/**
 * Greedy Manhattan-distance director:
 * Minimizes total Manhattan distance to a placement at the next cue (or home),
 * considering legal full execution only, breaking ties by target order.
 */
export function selectManhattanGreedyTarget(
  state: ChoreographyState,
  score: ScoreData,
): number[] | null {
  const possible = enumerateGeometricallyPossibleTargets(state, score);
  if (possible.length === 0) return null;

  const nextCue = score.cues.find((c) => c.tick > state.tick);
  let goalPlacements: number[][];
  if (nextCue) {
    const enumRes = enumeratePlacements(
      state.cells.length,
      score.blocked,
      nextCue.masks,
      500,
    );
    goalPlacements =
      enumRes.sampleAssignments.length > 0
        ? enumRes.sampleAssignments
        : [score.home];
  } else {
    goalPlacements = [score.home];
  }

  let bestTarget = possible[0];
  let bestDist = Infinity;

  for (const target of possible) {
    let minGoalDist = Infinity;
    for (const goal of goalPlacements) {
      let d = 0;
      for (let i = 0; i < target.length; i++) {
        d += manhattan(target[i], goal[i]);
      }
      if (d < minGoalDist) minGoalDist = d;
    }
    if (minGoalDist < bestDist) {
      bestDist = minGoalDist;
      bestTarget = target;
    }
  }

  return bestTarget;
}

/**
 * Compare a guaranteed/preferred policy sequence against a Manhattan-greedy director
 * on the uninterrupted run, reporting the earliest decision where they differ.
 */
export function compareGreedyVsGuaranteed(score: ScoreData) {
  let state: ChoreographyState = {
    tick: 0,
    cells: score.home,
    faultUsed: false,
  };
  const steps: Array<{
    tick: number;
    cells: number[];
    greedyTarget: number[] | null;
    guaranteedTarget: number[] | null;
    differs: boolean;
  }> = [];
  let earliestDifferenceBeat: number | null = null;

  while (state.tick < score.haze.length) {
    const greedy = selectManhattanGreedyTarget(state, score);
    const guaranteed =
      computeGuaranteedAdmissible(state, score).admissibleTargets[0] ?? null;
    const differs = JSON.stringify(greedy) !== JSON.stringify(guaranteed);
    if (differs && earliestDifferenceBeat === null) {
      earliestDifferenceBeat = state.tick;
    }
    steps.push({
      tick: state.tick,
      cells: state.cells,
      greedyTarget: greedy,
      guaranteedTarget: guaranteed,
      differs,
    });
    const nextMove = guaranteed ?? greedy;
    if (!nextMove) break;
    const sim = simulateOutcome(state, nextMove, -1, score);
    if (!sim.allowed || !sim.nextState) break;
    state = sim.nextState;
  }

  return {
    earliestDifferenceBeat,
    differs: earliestDifferenceBeat !== null,
    steps,
    justification:
      earliestDifferenceBeat === null
        ? "Strategies agree at every decision along the uninterrupted run for this score."
        : `Strategies first diverge at beat ${earliestDifferenceBeat}.`,
  };
}
