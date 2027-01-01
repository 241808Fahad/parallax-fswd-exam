const test = require("node:test");
const assert = require("node:assert/strict");
const rows = require("../data/studio.json");
const vis = require("../dist/visibility");
const { probability } = require("../dist/stage");

test("Module 4: session splits keep all 140 sessions intact", () => {
  const splits = vis.splitSessions(rows);
  assert.equal(splits.fit.length, 1500);
  assert.equal(splits.select.length, 300);
  assert.equal(splits.train.length, 1800);
  assert.equal(splits.test.length, 1000);
});

test("Module 4: model comparison, 5-band calibration, worst session, and deployed agreement", () => {
  const report = vis.compareVisibilityModels(rows, probability);
  assert.equal(report.finalEval.logistic.n, 1000);
  assert.equal(report.finalEval.logistic.bands.length, 5);
  assert.ok(report.finalEval.logistic.brier < report.finalEval.constant.brier);
  assert.ok(
    report.finalEval.interaction.brier < report.finalEval.constant.brier,
  );
  assert.ok(report.worstSession && report.worstSession.batch >= 91);
  // Offline logistic regression refit on 1..90 matches deployed stage.ts probability
  assert.ok(report.maxDeployedDiff < 1e-12);
});
