/**
 * Independent policy certificate verifier.
 * Intentionally does NOT import src/choreography.ts or src/planner.ts.
 */
import type { ScoreData } from "./geometry";
import type { PlanResult, LightingModel } from "./planner";

export interface VerificationResult {
  valid: boolean;
  errors: string[];
  checkedNodes: number;
}

const coord = (c: number): [number, number, number] => [
  c % 3,
  Math.floor(c / 3) % 3,
  Math.floor(c / 9),
];

const uniq = (a: number[]) => Array.from(new Set(a)).sort((x, y) => x - y);

function manhattan(a: number, b: number): number {
  const [x1, y1, z1] = coord(a);
  const [x2, y2, z2] = coord(b);
  return Math.abs(x1 - x2) + Math.abs(y1 - y2) + Math.abs(z1 - z2);
}

function collides(a0: number, a1: number, b0: number, b1: number): boolean {
  if (a1 === b1) return true;
  if (a0 === b1 && b0 === a1) return true;
  const [ax0, ay0, az0] = coord(a0);
  const [ax1, ay1, az1] = coord(a1);
  const [bx0, by0, bz0] = coord(b0);
  const [bx1, by1, bz1] = coord(b1);
  return (
    ax0 + ax1 === bx0 + bx1 &&
    ay0 + ay1 === by0 + by1 &&
    az0 + az1 === bz0 + bz1
  );
}

function project(cells: number[]): [number[], number[], number[], number[]] {
  const e: number[] = [];
  const w: number[] = [];
  const r: number[] = [];
  const s: number[] = [];
  for (const c of cells) {
    const [x, y, z] = coord(c);
    e.push(x + 3 * z);
    w.push(y + 3 * z);
    r.push(x + 3 * y);
    s.push(x + y + 5 * z);
  }
  return [uniq(e), uniq(w), uniq(r), uniq(s)];
}

function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5);
}

export function verifyCertificate(
  cert: PlanResult,
  score: ScoreData,
  model: LightingModel,
): VerificationResult {
  const errors: string[] = [];
  if (!cert || !cert.feasible || !cert.rootId || !cert.nodes) {
    return {
      valid: false,
      errors: ["Certificate is missing or not marked feasible."],
      checkedNodes: 0,
    };
  }
  const root = cert.nodes[cert.rootId];
  if (!root) {
    return {
      valid: false,
      errors: [`Root node ${cert.rootId} not found in certificate.`],
      checkedNodes: 0,
    };
  }
  if (
    root.tick !== 0 ||
    root.faultUsed !== false ||
    !Array.isArray(root.cells) ||
    root.cells.length !== score.home.length ||
    !root.cells.every((c, i) => c === score.home[i])
  ) {
    errors.push(
      "Root node does not match opening state (tick=0, faultUsed=false, home pose).",
    );
  }

  const H = score.haze.length;
  const blocked = new Set(score.blocked);
  const visiting = new Set<string>();
  const verified = new Map<string, [number, number]>();
  let checkedNodes = 0;

  function checkNode(nodeId: string): [number, number] | null {
    if (verified.has(nodeId)) return verified.get(nodeId)!;
    if (visiting.has(nodeId)) {
      errors.push(`Cycle detected at node ${nodeId}.`);
      return null;
    }
    const node = cert.nodes[nodeId];
    if (!node) {
      errors.push(`Missing node ${nodeId}.`);
      return null;
    }
    if (
      !Array.isArray(node.cells) ||
      node.cells.length !== score.home.length ||
      !Array.isArray(node.target) ||
      node.target.length !== node.cells.length
    ) {
      errors.push(`Node ${nodeId} has invalid cells or target.`);
      return null;
    }

    visiting.add(nodeId);
    checkedNodes++;

    // Validate move geometry (exact Manhattan step, no wrap-around)
    const moving: number[] = [];
    const targetSet = new Set<number>();
    let energy = 0;
    for (let i = 0; i < node.cells.length; i++) {
      const t = node.target[i];
      if (!Number.isInteger(t) || t < 0 || t > 17 || blocked.has(t)) {
        errors.push(`Node ${nodeId} target cell ${t} is invalid or blocked.`);
        visiting.delete(nodeId);
        return null;
      }
      if (targetSet.has(t)) {
        errors.push(`Node ${nodeId} has duplicate destination cell ${t}.`);
        visiting.delete(nodeId);
        return null;
      }
      targetSet.add(t);
      const stepDist = manhattan(t, node.cells[i]);
      if (stepDist > 1) {
        errors.push(
          `Node ${nodeId} has non-unit move ${node.cells[i]}->${t} for cube ${i}.`,
        );
        visiting.delete(nodeId);
        return null;
      }
      if (stepDist === 1) {
        moving.push(i);
        energy += Math.abs(t - node.cells[i]) === 9 ? 2 : 1;
      }
    }
    if (moving.length > 2) {
      errors.push(`Node ${nodeId} moves more than 2 cubes.`);
      visiting.delete(nodeId);
      return null;
    }

    const expectedOutcomes = node.faultUsed ? [-1] : [-1, ...moving];
    let worst: [number, number] | null = null;
    const prevWall = project(node.cells)[3];

    for (const outcome of expectedOutcomes) {
      const succId = node.successors[String(outcome)];
      if (!succId) {
        errors.push(`Node ${nodeId} missing successor for outcome ${outcome}.`);
        continue;
      }
      const realised = node.target.map((v, i) =>
        i === outcome ? node.cells[i] : v,
      );
      let hit = false;
      for (let i = 0; i < realised.length; i++) {
        for (let j = i + 1; j < realised.length; j++) {
          if (
            collides(node.cells[i], realised[i], node.cells[j], realised[j])
          ) {
            errors.push(
              `Node ${nodeId} outcome ${outcome} causes collision between cubes ${i} and ${j}.`,
            );
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
      if (hit) continue;

      const proj = project(realised);
      const visWall = uniq([...prevWall, ...proj[3]]);
      if (score.seal.every((p) => visWall.includes(p))) {
        errors.push(
          `Node ${nodeId} outcome ${outcome} breaches salt wall seal.`,
        );
        continue;
      }

      const nextTick = node.tick + 1;
      const cue = score.cues.find((c) => c.tick === nextTick);
      if (cue) {
        const ok = cue.masks.every(
          (req, idx) =>
            req.length === proj[idx].length &&
            req.every((px) => proj[idx].includes(px)),
        );
        if (!ok) {
          errors.push(
            `Node ${nodeId} outcome ${outcome} fails cue at beat ${nextTick}.`,
          );
          continue;
        }
      }

      const freshCount = proj[3].filter((m) => !prevWall.includes(m)).length;
      const movedCount = realised.filter((c, i) => c !== node.cells[i]).length;
      const contrast = 20 * freshCount;
      const focus = 100 - 20 * movedCount;
      const haze = score.haze[node.tick];
      const x = [1, contrast / 100, focus / 100, haze / 25];
      const z = x.reduce((a, v, i) => a + v * model.w[i], 0);
      const p = 1 / (1 + Math.exp(-z));
      const loss = roundHalfUp(1000 * (1 - p));

      let tail: [number, number] | null = null;
      if (succId === "CLOSING") {
        if (nextTick !== H) {
          errors.push(
            `Node ${nodeId} claims CLOSING at beat ${nextTick} != ${H}.`,
          );
          continue;
        }
        if (!realised.every((c, i) => c === score.home[i])) {
          errors.push(
            `Node ${nodeId} outcome ${outcome} does not return home at H.`,
          );
          continue;
        }
        tail = [0, 0];
      } else {
        if (visiting.has(succId)) {
          errors.push(`Cycle detected at node ${succId}.`);
          continue;
        }
        const succNode = cert.nodes[succId];
        if (!succNode) {
          errors.push(`Missing successor node ${succId}.`);
          continue;
        }
        const expectedFault = node.faultUsed || outcome >= 0;
        if (
          succNode.tick !== nextTick ||
          succNode.faultUsed !== expectedFault ||
          !realised.every((c, i) => c === succNode.cells[i])
        ) {
          errors.push(
            `Node ${nodeId} outcome ${outcome} successor ${succId} state mismatch.`,
          );
          continue;
        }
        tail = checkNode(succId);
      }

      if (tail) {
        const total: [number, number] = [energy + tail[0], loss + tail[1]];
        if (
          !worst ||
          total[0] > worst[0] ||
          (total[0] === worst[0] && total[1] > worst[1])
        ) {
          worst = total;
        }
      }
    }

    visiting.delete(nodeId);
    if (!worst) return null;

    if (worst[0] !== node.value[0] || worst[1] !== node.value[1]) {
      errors.push(
        `Node ${nodeId} value mismatch: certificate=[${node.value}], recomputed=[${worst}].`,
      );
    }
    verified.set(nodeId, worst);
    return worst;
  }

  checkNode(cert.rootId);
  return { valid: errors.length === 0, errors, checkedNodes };
}
