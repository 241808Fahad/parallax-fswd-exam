const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const choreo = require("../dist/choreography");

const orbit = JSON.parse(fs.readFileSync("data/orbit.json", "utf8"));

test("Module 3: simultaneous movement, vacated cell, and swap rejection", () => {
  const state = { tick: 0, cells: [0, 1, 16], faultUsed: false };
  // B (1->2) vacates 1, A (0->1) enters 1: legal
  const ok = choreo.simulateOutcome(state, [1, 2, 16], -1, orbit);
  assert.equal(ok.allowed, true);
  assert.deepEqual(ok.realisedCells, [1, 2, 16]);

  // Swap A(0->1) and B(1->0): illegal
  const swap = choreo.simulateOutcome(state, [1, 0, 16], -1, orbit);
  assert.equal(swap.allowed, false);
  assert.match(swap.reason, /Collision/);
});

test("Module 3: stall simulation and fault allowance", () => {
  const state = { tick: 0, cells: [0, 2, 16], faultUsed: false };
  // Move A (0->1), stall A (outcome 0)
  const stalled = choreo.simulateOutcome(state, [1, 2, 16], 0, orbit);
  assert.equal(stalled.allowed, true);
  assert.deepEqual(stalled.realisedCells, [0, 2, 16]);
  assert.equal(stalled.nextState.tick, 1);
  assert.equal(stalled.nextState.faultUsed, true);

  // Second stall must be rejected
  const second = choreo.simulateOutcome(
    stalled.nextState,
    [1, 2, 16],
    0,
    orbit,
  );
  assert.equal(second.allowed, false);
  assert.match(second.reason, /Stall allowance/);
});

test("Module 3: guaranteed admissible counts on orbit.json", () => {
  const init = { tick: 0, cells: orbit.home, faultUsed: false };
  const res = choreo.computeGuaranteedAdmissible(init, orbit);
  assert.ok(res.geometricallyPossibleCount > 0);
  assert.ok(res.guaranteedAdmissibleCount > 0);
  assert.ok(res.guaranteedAdmissibleCount <= res.geometricallyPossibleCount);
});

test("Module 3: Manhattan-greedy target selection", () => {
  const init = { tick: 0, cells: orbit.home, faultUsed: false };
  const target = choreo.selectManhattanGreedyTarget(init, orbit);
  assert.ok(Array.isArray(target));
  assert.equal(target.length, orbit.home.length);
});
