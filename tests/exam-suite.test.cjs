const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const geom = require("../dist/geometry");
const choreo = require("../dist/choreography");
const vis = require("../dist/visibility");
const planner = require("../dist/planner");
const verifier = require("../dist/verifier");
const show = require("../dist/show");
const model = require("../data/model.json");

const orbit = JSON.parse(fs.readFileSync("data/orbit.json", "utf8"));

test("Module 10: validateScore rejects blocked home cell and out-of-range haze", () => {
  const s = JSON.parse(JSON.stringify(orbit));
  s.home[0] = s.blocked[0];
  s.haze[0] = 99;
  const res = geom.validateScore(s);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes("blocked")));
  assert.ok(res.errors.some((e) => e.includes("haze")));
});

test("Module 10: validateScore rejects non-increasing cue ticks and >4 blocked cells", () => {
  const s = JSON.parse(JSON.stringify(orbit));
  s.blocked = [1, 3, 5, 7, 11];
  s.cues = [
    { tick: 3, masks: [[0], [0], [0]] },
    { tick: 2, masks: [[0], [0], [0]] },
  ];
  const res = geom.validateScore(s);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes("at most 4")));
  assert.ok(res.errors.some((e) => e.includes("strictly increasing")));
});

test("Module 10: multiple cubes on same ray cast a single dark pixel", () => {
  // Cell 0 (0,0,0) and cell 3 (0,1,0) both project to East pixel 0 (x+3z=0)
  const masks = geom.projectPose([0, 3]);
  assert.deepEqual(masks[0], [0]);
  assert.deepEqual(geom.locateCubesOnRay([0, 3], 0, 0), [0, 1]);
});

test("Module 10: stationary frame advances beat cleanly", () => {
  const state = { tick: 0, cells: [0, 2, 16], faultUsed: false };
  const res = choreo.simulateOutcome(state, [0, 2, 16], -1, orbit);
  assert.equal(res.allowed, true);
  assert.equal(res.movingLabels.length, 0);
  assert.equal(res.nextState.tick, 1);
  assert.equal(res.nextState.faultUsed, false);
});

test("Module 10: stall on stationary cube is rejected", () => {
  const state = { tick: 0, cells: [0, 2, 16], faultUsed: false };
  const res = choreo.simulateOutcome(state, [1, 2, 16], 1, orbit);
  assert.equal(res.allowed, false);
  assert.match(res.reason, /not moving/);
});

test("Module 10: closing beat H rejects non-home pose", () => {
  const noLastCue = {
    ...orbit,
    cues: orbit.cues.filter((c) => c.tick !== orbit.haze.length),
  };
  const state = {
    tick: noLastCue.haze.length - 1,
    cells: [1, 2, 16],
    faultUsed: false,
  };
  const res = choreo.simulateOutcome(state, [1, 2, 16], -1, noLastCue);
  assert.equal(res.allowed, false);
  assert.match(res.reason, /home cells/);
});

test("Module 10: energy charges full requested cost even when cube stalls", () => {
  // Vertical move of A: 0 -> 9 (cost 2), stall A so realised is [0, 2, 16]
  const state = { tick: 0, cells: [0, 2, 16], faultUsed: false };
  const [energy, loss] = planner.computeStepCost(
    state,
    [9, 2, 16],
    [0, 2, 16],
    orbit,
    model,
  );
  assert.equal(energy, 2);
  assert.ok(Number.isInteger(loss) && loss >= 0 && loss <= 1000);
});

test("Module 10: applyCueEdits toggles pixels immutably", () => {
  const once = planner.applyCueEdits(orbit, [{ beat: 2, screen: 0, pixel: 1 }]);
  assert.ok(once.cues[0].masks[0].includes(1));
  assert.ok(!orbit.cues[0].masks[0].includes(1));
  const twice = planner.applyCueEdits(once, [{ beat: 2, screen: 0, pixel: 1 }]);
  assert.ok(!twice.cues[0].masks[0].includes(1));
});

test("Module 10: independent verifier rejects missing branch and cycle", () => {
  const smallScore = {
    title: "Verifier Edge",
    home: [0, 2],
    blocked: [4],
    seal: [0, 1, 2],
    haze: [2, 2, 2, 2],
    cues: [],
  };
  const init = { tick: 0, cells: [0, 2], faultUsed: false };
  const plan = planner.solveExactPolicy(init, smallScore, model);

  // Missing branch
  const missing = JSON.parse(JSON.stringify(plan));
  delete missing.nodes[missing.rootId].successors["-1"];
  const r1 = verifier.verifyCertificate(missing, smallScore, model);
  assert.equal(r1.valid, false);
  assert.ok(r1.errors.some((e) => e.includes("missing successor")));

  // Self-cycle
  const cycle = JSON.parse(JSON.stringify(plan));
  cycle.nodes[cycle.rootId].successors["-1"] = cycle.rootId;
  const r2 = verifier.verifyCertificate(cycle, smallScore, model);
  assert.equal(r2.valid, false);
  assert.ok(r2.errors.some((e) => e.includes("Cycle detected")));
});

test("Module 10: independent verifier rejects premature CLOSING", () => {
  const smallScore = {
    title: "Premature Close",
    home: [0, 2],
    blocked: [4],
    seal: [0, 1, 2],
    haze: [2, 2, 2, 2],
    cues: [],
  };
  const init = { tick: 0, cells: [0, 2], faultUsed: false };
  const plan = planner.solveExactPolicy(init, smallScore, model);
  const premature = JSON.parse(JSON.stringify(plan));
  premature.nodes[premature.rootId].successors["-1"] = "CLOSING";
  const r = verifier.verifyCertificate(premature, smallScore, model);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("CLOSING")));
});

test("Module 10: visibility evaluateModel marks empty calibration bands explicitly", () => {
  const rows = [{ batch: 1, contrast: 0, focus: 100, haze: 0, visible: 1 }];
  const ev = vis.evaluateModel(rows, () => 0.95);
  assert.equal(ev.bands.length, 5);
  assert.equal(ev.bands[0].empty, true);
  assert.equal(ev.bands[0].predicted, null);
  assert.equal(ev.bands[0].observed, null);
  assert.equal(ev.bands[4].empty, false);
  assert.equal(ev.bands[4].n, 1);
});

test("Module 10: show decide rejects stale version and wrong role", () => {
  const s = show.opening();
  assert.throws(
    () =>
      show.decide(s, { action: "open", key: "k1", version: 99 }, "director"),
    /Stale|version|Conflict/i,
  );
  assert.throws(
    () => show.decide(s, { action: "open", key: "k2", version: 0 }, "operator"),
    /Only|Forbidden|director/i,
  );
});
