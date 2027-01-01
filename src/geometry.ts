export type ScreenIndex = 0 | 1 | 2; // 0: East, 1: West, 2: Roof

export interface ScoreCue {
  tick: number;
  masks: [number[], number[], number[]];
}

export interface ScoreData {
  title: string;
  home: number[];
  blocked: number[];
  seal: number[];
  haze: number[];
  cues: ScoreCue[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface SaltWallAnalysis {
  previousMarks: number[];
  currentMarks: number[];
  visibleImage: number[];
  fresh: number[];
  persisting: number[];
  both: number[];
  breach: boolean;
  responsibleCubes: Record<number, { prev: number[]; curr: number[] }>;
}

export interface PlacementEnumeration {
  distinctSetsCount: number;
  distinctAssignmentsCount: number;
  distinctSets: number[][];
  sampleAssignments: number[][];
}

export const CUBE_LABELS = ["A", "B", "C", "D"] as const;

export function cellToCoord(cell: number): [number, number, number] {
  return [cell % 3, Math.floor(cell / 3) % 3, Math.floor(cell / 9)];
}

export function coordToCell(x: number, y: number, z: number): number {
  return x + 3 * y + 9 * z;
}

export function uniqueSorted(arr: number[]): number[] {
  return Array.from(new Set(arr)).sort((a, b) => a - b);
}

export function projectCell(cell: number): [number, number, number, number] {
  const [x, y, z] = cellToCoord(cell);
  return [x + 3 * z, y + 3 * z, x + 3 * y, x + y + 5 * z];
}

export function projectPose(
  cells: number[],
): [number[], number[], number[], number[]] {
  const east: number[] = [];
  const west: number[] = [];
  const roof: number[] = [];
  const wall: number[] = [];
  for (const c of cells) {
    const [e, w, r, s] = projectCell(c);
    east.push(e);
    west.push(w);
    roof.push(r);
    wall.push(s);
  }
  return [
    uniqueSorted(east),
    uniqueSorted(west),
    uniqueSorted(roof),
    uniqueSorted(wall),
  ];
}

export function validateScore(raw: unknown): ValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object") {
    return { valid: false, errors: ["Score must be a JSON object."] };
  }
  const s = raw as Record<string, unknown>;

  if (typeof s.title !== "string" || s.title.trim().length === 0) {
    errors.push("title must be a non-empty string.");
  }

  // Validate blocked
  const blockedSet = new Set<number>();
  if (!Array.isArray(s.blocked)) {
    errors.push("blocked must be an array.");
  } else {
    if (s.blocked.length > 4) {
      errors.push("blocked may contain at most 4 cells.");
    }
    for (const c of s.blocked) {
      if (!Number.isInteger(c) || c < 0 || c > 17) {
        errors.push(`Invalid blocked cell: ${String(c)}.`);
      } else if (blockedSet.has(c)) {
        errors.push(`Duplicate blocked cell: ${c}.`);
      } else {
        blockedSet.add(c);
      }
    }
  }

  // Validate home
  const homeSet = new Set<number>();
  if (!Array.isArray(s.home)) {
    errors.push("home must be an array.");
  } else {
    if (s.home.length < 2 || s.home.length > 4) {
      errors.push("home must contain 2 to 4 cubes.");
    }
    for (const c of s.home) {
      if (!Number.isInteger(c) || c < 0 || c > 17) {
        errors.push(`Invalid home cell: ${String(c)}.`);
      } else if (blockedSet.has(c)) {
        errors.push(`Home cell ${c} is blocked.`);
      } else if (homeSet.has(c)) {
        errors.push(`Duplicate home cell: ${c}.`);
      } else {
        homeSet.add(c);
      }
    }
  }

  // Validate seal
  const sealSet = new Set<number>();
  if (!Array.isArray(s.seal) || s.seal.length === 0) {
    errors.push("seal must be a non-empty array of pixels 0..9.");
  } else {
    for (const p of s.seal) {
      if (!Number.isInteger(p) || p < 0 || p > 9) {
        errors.push(`Invalid seal pixel: ${String(p)}.`);
      } else if (sealSet.has(p)) {
        errors.push(`Duplicate seal pixel: ${p}.`);
      } else {
        sealSet.add(p);
      }
    }
  }

  // Validate haze
  let H = 0;
  if (!Array.isArray(s.haze)) {
    errors.push("haze must be an array.");
  } else {
    H = s.haze.length;
    if (H < 4 || H > 8) {
      errors.push("haze length (beats H) must be between 4 and 8.");
    }
    for (const h of s.haze) {
      if (!Number.isInteger(h) || h < 0 || h > 25) {
        errors.push(`Invalid haze value: ${String(h)} (must be 0..25).`);
      }
    }
  }

  // Validate cues
  if (!Array.isArray(s.cues)) {
    errors.push("cues must be an array.");
  } else {
    let prevTick = 0;
    const screenLimits = [5, 5, 8];
    const screenNames = ["East", "West", "Roof"];
    for (let idx = 0; idx < s.cues.length; idx++) {
      const cue = s.cues[idx] as Record<string, unknown>;
      if (!cue || typeof cue !== "object") {
        errors.push(`Cue ${idx} must be an object.`);
        continue;
      }
      if (
        !Number.isInteger(cue.tick) ||
        (cue.tick as number) < 1 ||
        (H > 0 && (cue.tick as number) > H)
      ) {
        errors.push(`Cue ${idx} has invalid tick: ${String(cue.tick)}.`);
      } else if ((cue.tick as number) <= prevTick) {
        errors.push(`Cue ${idx} tick ${cue.tick} is not strictly increasing.`);
      } else {
        prevTick = cue.tick as number;
      }

      if (!Array.isArray(cue.masks) || cue.masks.length !== 3) {
        errors.push(`Cue ${idx} masks must have exactly 3 arrays.`);
      } else {
        for (let scr = 0; scr < 3; scr++) {
          const mask = cue.masks[scr];
          if (!Array.isArray(mask)) {
            errors.push(
              `Cue ${idx} ${screenNames[scr]} mask must be an array.`,
            );
            continue;
          }
          const seen = new Set<number>();
          for (const px of mask) {
            if (!Number.isInteger(px) || px < 0 || px > screenLimits[scr]) {
              errors.push(
                `Cue ${idx} ${screenNames[scr]} has invalid pixel: ${String(px)}.`,
              );
            } else if (seen.has(px)) {
              errors.push(
                `Cue ${idx} ${screenNames[scr]} has duplicate pixel: ${px}.`,
              );
            } else {
              seen.add(px);
            }
          }
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Locate every cube (0-based index) on the ray of a given screen pixel.
 */
export function locateCubesOnRay(
  cells: number[],
  screen: ScreenIndex,
  pixel: number,
): number[] {
  const hits: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    const proj = projectCell(cells[i]);
    if (proj[screen] === pixel) {
      hits.push(i);
    }
  }
  return hits;
}

/**
 * Reveal a cube's contribution on all screens and what remains dark if removed.
 */
export function previewCubeRemoval(cells: number[], cubeIndex: number) {
  const full = projectPose(cells);
  const remainingCells = cells.filter((_, idx) => idx !== cubeIndex);
  const withoutCube = projectPose(remainingCells);
  const cubeProj = projectCell(cells[cubeIndex]);
  return {
    cubeIndex,
    label: CUBE_LABELS[cubeIndex] ?? String(cubeIndex),
    cubePixels: cubeProj,
    fullMasks: full,
    remainingMasks: withoutCube,
  };
}

/**
 * Enumerate all placements (occupied cell sets and labelled assignments)
 * satisfying the three audience masks, cell limits, and blocked cells.
 */
export function enumeratePlacements(
  numCubes: number,
  blocked: number[],
  masks: [number[], number[], number[]],
  maxSampleAssignments = 200,
): PlacementEnumeration {
  const blockedSet = new Set(blocked);
  const targetE = uniqueSorted(masks[0]);
  const targetW = uniqueSorted(masks[1]);
  const targetR = uniqueSorted(masks[2]);
  const eSet = new Set(targetE);
  const wSet = new Set(targetW);
  const rSet = new Set(targetR);

  // Candidate cells that project onto all three requested masks
  const candidates: number[] = [];
  for (let c = 0; c < 18; c++) {
    if (blockedSet.has(c)) continue;
    const [e, w, r] = projectCell(c);
    if (eSet.has(e) && wSet.has(w) && rSet.has(r)) {
      candidates.push(c);
    }
  }

  const distinctSets: number[][] = [];
  const chosen: number[] = [];

  function backtrack(startIdx: number) {
    if (chosen.length === numCubes) {
      const [pe, pw, pr] = projectPose(chosen);
      if (
        pe.length === targetE.length &&
        pw.length === targetW.length &&
        pr.length === targetR.length &&
        pe.every((v, i) => v === targetE[i]) &&
        pw.every((v, i) => v === targetW[i]) &&
        pr.every((v, i) => v === targetR[i])
      ) {
        distinctSets.push([...chosen]);
      }
      return;
    }
    for (let i = startIdx; i < candidates.length; i++) {
      chosen.push(candidates[i]);
      backtrack(i + 1);
      chosen.pop();
    }
  }

  backtrack(0);

  // Each distinct set of k cubes has k! labelled assignments
  let factorial = 1;
  for (let i = 2; i <= numCubes; i++) factorial *= i;
  const distinctAssignmentsCount = distinctSets.length * factorial;

  // Generate sample permutations up to maxSampleAssignments
  const sampleAssignments: number[][] = [];
  function permute(arr: number[], l: number) {
    if (sampleAssignments.length >= maxSampleAssignments) return;
    if (l === arr.length) {
      sampleAssignments.push([...arr]);
      return;
    }
    for (let i = l; i < arr.length; i++) {
      [arr[l], arr[i]] = [arr[i], arr[l]];
      permute(arr, l + 1);
      [arr[l], arr[i]] = [arr[i], arr[l]];
    }
  }
  for (const s of distinctSets) {
    if (sampleAssignments.length >= maxSampleAssignments) break;
    permute([...s], 0);
  }

  return {
    distinctSetsCount: distinctSets.length,
    distinctAssignmentsCount,
    distinctSets,
    sampleAssignments,
  };
}

/**
 * Analyse the Salt Wall between previous pose and current pose.
 */
export function analyseSaltWall(
  prevCells: number[] | null,
  currCells: number[],
  seal: number[],
): SaltWallAnalysis {
  const currMarks = projectPose(currCells)[3];
  const prevMarks = prevCells ? projectPose(prevCells)[3] : [];
  const visibleImage = prevCells
    ? uniqueSorted([...prevMarks, ...currMarks])
    : currMarks;

  const prevSet = new Set(prevMarks);
  const currSet = new Set(currMarks);

  const fresh = currMarks.filter((m) => !prevSet.has(m));
  const persisting = prevMarks.filter((m) => !currSet.has(m));
  const both = currMarks.filter((m) => prevSet.has(m));
  const breach = seal.length > 0 && seal.every((p) => visibleImage.includes(p));

  const responsibleCubes: Record<number, { prev: number[]; curr: number[] }> =
    {};
  for (const m of visibleImage) {
    const prevOwners: number[] = [];
    const currOwners: number[] = [];
    if (prevCells) {
      prevCells.forEach((c, idx) => {
        if (projectCell(c)[3] === m) prevOwners.push(idx);
      });
    }
    currCells.forEach((c, idx) => {
      if (projectCell(c)[3] === m) currOwners.push(idx);
    });
    responsibleCubes[m] = { prev: prevOwners, curr: currOwners };
  }

  return {
    previousMarks: prevMarks,
    currentMarks: currMarks,
    visibleImage,
    fresh,
    persisting,
    both,
    breach,
    responsibleCubes,
  };
}

/**
 * Run the Caretaker's Experiment:
 * Home [0, 2, 16], no blocked cells, seal [0, 1, 2].
 * Compare full execution of A->3 ([3, 2, 16]) vs stall of A ([0, 2, 16]).
 */
export function runCaretakersExperiment() {
  const home = [0, 2, 16];
  const seal = [0, 1, 2];
  const movedA = [3, 2, 16];
  const stalledA = [0, 2, 16];

  const fullExecution = analyseSaltWall(home, movedA, seal);
  const stalledExecution = analyseSaltWall(home, stalledA, seal);

  return {
    setup: { home, blocked: [], seal, target: movedA },
    fullExecution,
    stalledExecution,
    explanation:
      "Both outcomes start from [0, 2, 16] (wall marks [0, 2, 8]). Moving A to 3 produces marks [1, 2, 8], so the two-beat union is [0, 1, 2, 8] which breaches seal [0, 1, 2]. If A stalls at 0, the wall remains [0, 2, 8] with no breach. Thus the operator's receipt (outcome -1 vs 0) is essential to interpret the photograph.",
  };
}
