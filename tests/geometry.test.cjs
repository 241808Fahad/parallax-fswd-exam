const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const geom = require("../dist/geometry");

test("Module 2: coordinate and projection equations", () => {
  assert.deepEqual(geom.cellToCoord(0), [0, 0, 0]);
  assert.deepEqual(geom.cellToCoord(16), [1, 2, 1]);
  assert.equal(geom.coordToCell(1, 2, 1), 16);
  // Cell 16: x=1, y=2, z=1 -> East=4, West=5, Roof=7, Wall=8
  assert.deepEqual(geom.projectCell(16), [4, 5, 7, 8]);
});

test("Module 2: score validation accepts orbit.json and tide.json and rejects malformed", () => {
  const orbit = JSON.parse(fs.readFileSync("data/orbit.json", "utf8"));
  const tide = JSON.parse(fs.readFileSync("data/tide.json", "utf8"));
  assert.equal(geom.validateScore(orbit).valid, true);
  assert.equal(geom.validateScore(tide).valid, true);

  const bad = {
    title: "",
    home: [0, 0],
    blocked: [4, 4, 18],
    seal: [],
    haze: [1, 2],
    cues: [{ tick: 2, masks: [[0, 0], [1], [2]] }],
  };
  const res = geom.validateScore(bad);
  assert.equal(res.valid, false);
  assert.ok(res.errors.length >= 5);
});

test("Module 2: ray lookup and cube removal preview", () => {
  // Home [0, 2, 16]: A=0 (0,0,0), B=2 (2,0,0), C=16 (1,2,1)
  // On West (y + 3z): A->0, B->0, C->5. So West pixel 0 has cubes [0, 1] (A and B).
  const hits = geom.locateCubesOnRay([0, 2, 16], 1, 0);
  assert.deepEqual(hits, [0, 1]);

  const preview = geom.previewCubeRemoval([0, 2, 16], 0);
  assert.equal(preview.label, "A");
  // Removing A leaves [2, 16]: East [2, 4], West [0, 5], Roof [2, 7]
  assert.deepEqual(preview.remainingMasks[0], [2, 4]);
  assert.deepEqual(preview.remainingMasks[1], [0, 5]);
});

test("Module 2: placement enumeration distinguishes sets and labelled assignments", () => {
  const masks = geom.projectPose([0, 2, 16]).slice(0, 3);
  const res = geom.enumeratePlacements(3, [4, 9], masks);
  assert.ok(res.distinctSetsCount >= 1);
  assert.equal(res.distinctAssignmentsCount, res.distinctSetsCount * 6);
});

test("Module 2: Salt Wall & Caretaker's Experiment", () => {
  const exp = geom.runCaretakersExperiment();
  assert.deepEqual(exp.fullExecution.previousMarks, [0, 2, 8]);
  assert.deepEqual(exp.fullExecution.currentMarks, [1, 2, 8]);
  assert.deepEqual(exp.fullExecution.visibleImage, [0, 1, 2, 8]);
  assert.deepEqual(exp.fullExecution.fresh, [1]);
  assert.deepEqual(exp.fullExecution.both, [2, 8]);
  assert.equal(exp.fullExecution.breach, true);

  assert.equal(exp.stalledExecution.breach, false);
  assert.deepEqual(exp.stalledExecution.visibleImage, [0, 2, 8]);
});
