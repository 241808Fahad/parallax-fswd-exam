const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../data/model.json");
const planner = require("../dist/planner");
const verifier = require("../dist/verifier");
const geom = require("../dist/geometry");

const smallScore = {
  title: "Small Test Show",
  home: [0, 2],
  blocked: [4],
  seal: [0, 1, 2],
  haze: [2, 2, 2, 2],
  cues: [
    {
      tick: 2,
      masks: geom.projectPose([0, 2]).slice(0, 3),
    },
  ],
};

test("Module 5: exact decision solves small instance and returns certificate", () => {
  const init = { tick: 0, cells: smallScore.home, faultUsed: false };
  const plan = planner.solveExactPolicy(init, smallScore, model);
  assert.equal(plan.feasible, true);
  assert.deepEqual(plan.value[0], 0); // Staying home costs 0 energy
  assert.ok(plan.statesExplored > 0);
  assert.ok(plan.nodes[plan.rootId]);
});

test("Module 5: independent verifier accepts valid certificate and rejects tampering", () => {
  const init = { tick: 0, cells: smallScore.home, faultUsed: false };
  const plan = planner.solveExactPolicy(init, smallScore, model);
  const ok = verifier.verifyCertificate(plan, smallScore, model);
  assert.equal(ok.valid, true);
  assert.equal(ok.errors.length, 0);

  // Tamper with root value
  const tampered = JSON.parse(JSON.stringify(plan));
  tampered.nodes[tampered.rootId].value[0] += 99;
  const bad = verifier.verifyCertificate(tampered, smallScore, model);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.includes("value mismatch")));
});

test("Module 5: minimum cue edit repairs a 1-pixel infeasible score", () => {
  // Toggle East pixel 1 into cue at tick 2 (cannot be formed by [0, 2] alone)
  const broken = JSON.parse(JSON.stringify(smallScore));
  broken.cues[0].masks[0] = [0, 1, 2];
  broken.home = [0, 2];
  const res = planner.findMinimumCueEdits(broken, model, 1);
  assert.ok(res !== null);
  assert.equal(res.edits.length, 1);
  assert.equal(res.edits[0].beat, 2);
  assert.equal(res.edits[0].screen, 0);
  assert.equal(res.edits[0].pixel, 1);
});
