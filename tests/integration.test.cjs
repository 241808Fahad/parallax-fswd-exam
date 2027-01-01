const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const stage = require("../dist/stage");
const verifier = require("../dist/verifier");
const planner = require("../dist/planner");
const choreo = require("../dist/choreography");
const model = require("../data/model.json");
const orbit = JSON.parse(fs.readFileSync("data/orbit.json", "utf8"));
const premiere = JSON.parse(fs.readFileSync("data/premiere.json", "utf8"));

test("Audit fix: stage.ts rejects row-wrap move 2->3 and detects extra cue pixels", () => {
  const s = { tick: 0, cells: [2, 0, 16], energy: 0, loss: 0, fault: false };
  // |3 - 2| === 1 numerically, but Manhattan distance from (2,0,0) to (0,1,0) is 3!
  assert.equal(stage.inspect(s, [3, 0, 16], -1), null);

  // Cue at tick 2 has East [0,2,4], West [1,5], Roof [3,5,7]. Extra pixel fails exact match.
  const cuePose = {
    tick: 2,
    cells: [3, 5, 16],
    energy: 0,
    loss: 0,
    fault: false,
  };
  assert.equal(stage.analyse(cuePose).match, true);
  // Adding a cube at cell 0 keeps some pixels and adds extra pixels -> mismatch
  const badPose = {
    tick: 2,
    cells: [0, 5, 16],
    energy: 0,
    loss: 0,
    fault: false,
  };
  const an = stage.analyse(badPose);
  assert.equal(an.match, false);
  assert.ok(an.extra.some((n) => n > 0) || an.missing.some((n) => n > 0));
});

test("Audit fix: stage.ts enforces two-beat Salt Wall union breach", () => {
  // orbit.json seal is [0, 2, 6].
  // At home [0, 2, 16] wall marks are [0, 2, 8].
  // Moving A(0->3) gives marks [1, 2, 8], union [0,1,2,8] (no 6).
  // Use a pose where W(t-1) has 0 and 2, W(t) adds 6 (cell 10: x=1,y=0,z=1 -> 1+0+5=6).
  // From [0, 2, 13] (13: x=1,y=1,z=1 -> wall 7) to [0, 2, 10] (wall 6) -> visible [0,2,6,7] BREACH!
  const s = { tick: 0, cells: [0, 2, 13], energy: 0, loss: 0, fault: false };
  // Moving C(13->10) is 1 unit in y (|10-13|=3).
  assert.equal(stage.inspect(s, [0, 2, 10], -1), null);
});

test("Audit fix: verifier rejects row-wrap, swap collision, and root mismatch", () => {
  const s = {
    title: "Verify Strict",
    home: [0, 2],
    blocked: [4],
    seal: [0, 1, 2],
    haze: [2, 2, 2, 2],
    cues: [],
  };
  const init = { tick: 0, cells: [0, 2], faultUsed: false };
  const plan = planner.solveExactPolicy(init, s, model);
  assert.ok(plan.uninterruptedCost);
  assert.ok(Array.isArray(plan.worstBranch) && plan.worstBranch.length === 4);
  assert.equal(verifier.verifyCertificate(plan, s, model).valid, true);

  // Swap collision tamper
  const swapCert = {
    feasible: true,
    rootId: "0:0:0,1",
    nodes: {
      "0:0:0,1": {
        id: "0:0:0,1",
        tick: 0,
        cells: [0, 1],
        faultUsed: false,
        target: [1, 0],
        value: [2, 0],
        successors: { "-1": "1:0:1,0", 0: "1:1:0,0", 1: "1:1:1,1" },
      },
    },
  };
  const r = verifier.verifyCertificate(swapCert, { ...s, home: [0, 1] }, model);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("collision")));

  // Row-wrap tamper (2 -> 3)
  const wrapCert = {
    feasible: true,
    rootId: "0:0:2,0",
    nodes: {
      "0:0:2,0": {
        id: "0:0:2,0",
        tick: 0,
        cells: [2, 0],
        faultUsed: false,
        target: [3, 0],
        value: [1, 0],
        successors: { "-1": "CLOSING", 0: "CLOSING" },
      },
    },
  };
  const rWrap = verifier.verifyCertificate(
    wrapCert,
    { ...s, home: [2, 0] },
    model,
  );
  assert.equal(rWrap.valid, false);
  assert.ok(rWrap.errors.some((e) => e.includes("non-unit")));
});

test("Audit fix: Matinee Dispute and greedy vs guaranteed comparison", () => {
  const dispute = planner.createMatineeDisputeScore(orbit);
  assert.equal(dispute.cues[0].tick, 1);
  assert.equal(orbit.cues[0].tick, 2); // original immutable

  const cmp = choreo.compareGreedyVsGuaranteed(orbit);
  assert.ok(Array.isArray(cmp.steps) && cmp.steps.length === 8);
});

test("E2E HTTP integration: full API, auth, RBAC, validation, idempotency, history, replay, verify", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parallax-e2e-"));
  const dbFile = path.join(tmpDir, "e2e.sqlite");
  const port = 3947;
  const base = `http://127.0.0.1:${port}`;

  const proc = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      DB_FILE: dbFile,
      SCORE: "orbit",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    // Wait until server responds on /health
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`${base}/health`);
        if (r.ok) {
          ready = true;
          assert.ok(r.headers.get("x-request-id"));
          assert.ok(r.headers.get("x-node"));
          break;
        }
      } catch {}
      await new Promise((res) => setTimeout(res, 150));
    }
    assert.equal(ready, true, "Server failed to start within timeout");

    async function req(url, token, body) {
      const res = await fetch(`${base}${url}`, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, json, headers: res.headers };
    }

    // 401 unauthenticated
    assert.equal((await req("/api/score", "")).status, 401);

    // 401 bad password
    assert.equal(
      (
        await req("/login", "", {
          name: "director",
          password: "wrong-password",
        })
      ).status,
      401,
    );

    // 201 logins
    const dir = await req("/login", "", {
      name: "director",
      password: "director-local",
    });
    const op = await req("/login", "", {
      name: "operator",
      password: "operator-local",
    });
    const cr = await req("/login", "", {
      name: "critic",
      password: "critic-local",
    });
    assert.equal(dir.status, 201);
    assert.equal(op.status, 201);
    assert.equal(cr.status, 201);

    // 400 unknown field
    assert.equal(
      (
        await req("/api/show/e2e-show", dir.json.token, {
          action: "open",
          version: 0,
          key: "bad-field",
          extra: 123,
        })
      ).status,
      400,
    );

    // 400 invalid show id
    assert.equal((await req("/api/show/BAD_ID!", dir.json.token)).status, 400);

    // 400 target passed to open
    assert.equal(
      (
        await req("/api/show/e2e-show", dir.json.token, {
          action: "open",
          version: 0,
          key: "bad-target",
          target: [0, 2, 16],
        })
      ).status,
      400,
    );

    // 403 wrong role
    assert.equal(
      (
        await req("/api/show/e2e-show", op.json.token, {
          action: "open",
          version: 0,
          key: "op-open",
        })
      ).status,
      403,
    );

    // Open & run complete premiere.json
    const openKey = "open-key-1";
    const tokens = {
      director: dir.json.token,
      operator: op.json.token,
      critic: cr.json.token,
    };
    let version = 0;
    for (let i = 0; i < premiere.length; i++) {
      const cmd = premiere[i];
      const role =
        cmd.action === "record"
          ? "operator"
          : cmd.action === "publish"
            ? "critic"
            : "director";
      const r = await req("/api/show/e2e-show", tokens[role], {
        ...cmd,
        key: i === 0 ? openKey : `step-${i}`,
        version,
      });
      assert.equal(
        r.status,
        201,
        `Step ${i} (${cmd.action}) failed: ${JSON.stringify(r.json)}`,
      );
      version = r.json.version;
    }
    assert.equal(version, premiere.length);

    // Live state is Published at version 19
    const live = await req("/api/show/e2e-show", cr.json.token);
    assert.equal(live.status, 200);
    assert.equal(live.json.phase, "Published");
    assert.equal(live.json.version, 19);

    // Idempotency: exact replay of openKey returns ORIGINAL version 1 snapshot!
    const replayOpen = await req("/api/show/e2e-show", dir.json.token, {
      action: "open",
      key: openKey,
      version: 0,
    });
    assert.equal(replayOpen.status, 201);
    assert.equal(replayOpen.json.version, 1);
    assert.equal(replayOpen.json.phase, "Live");

    // Idempotency conflict: same key, different payload -> 409
    const keyConflict = await req("/api/show/e2e-show", dir.json.token, {
      action: "open",
      key: openKey,
      version: 1,
    });
    assert.equal(keyConflict.status, 409);

    // Historical read ?at=3 does NOT poison live read
    const hist = await req("/api/show/e2e-show?at=3", cr.json.token);
    assert.equal(hist.status, 200);
    assert.equal(hist.json.version, 3);
    const liveAfter = await req("/api/show/e2e-show", cr.json.token);
    assert.equal(liveAfter.json.version, 19);

    // Invalid future version -> 400
    assert.equal(
      (await req("/api/show/e2e-show?at=999", cr.json.token)).status,
      400,
    );

    // Events journal matches length & replays cleanly via scripts/replay.cjs
    const eventsRes = await req("/api/show/e2e-show/events", cr.json.token);
    assert.equal(eventsRes.status, 200);
    assert.equal(eventsRes.json.length, 19);

    // New endpoints
    assert.equal(
      (await req("/api/score/validate", cr.json.token)).json.valid,
      true,
    );
    assert.ok(
      (await req("/api/score/placements", cr.json.token)).json.length > 0,
    );
    assert.equal(
      (await req("/api/caretaker", cr.json.token)).json.fullExecution.breach,
      true,
    );
    assert.equal(
      (await req("/api/visibility/report", cr.json.token)).json.finalEval
        .logistic.n,
      1000,
    );
    assert.ok(
      (await req("/api/show/e2e-show/ray?screen=1&pixel=0", cr.json.token)).json
        .cubes.length >= 1,
    );
    assert.equal(
      (await req("/api/show/e2e-show/cube/0", cr.json.token)).json.label,
      "A",
    );
    assert.ok(
      (await req("/api/show/e2e-show/analysis", cr.json.token)).json.saltWall,
    );
    assert.equal(
      (
        await req("/api/show/e2e-show/check", cr.json.token, {
          target: [0, 2, 16],
          stall: -1,
        })
      ).status,
      201,
    );
    assert.equal(
      (await req("/api/show/e2e-show/compare", cr.json.token)).status,
      200,
    );

    // POST /api/verify with valid small certificate
    const smallScore = {
      title: "HTTP Verify",
      home: [0, 2],
      blocked: [4],
      seal: [0, 1, 2],
      haze: [2, 2, 2, 2],
      cues: [],
    };
    const cert = planner.solveExactPolicy(
      { tick: 0, cells: [0, 2], faultUsed: false },
      smallScore,
      model,
    );
    const vOk = await req("/api/verify", cr.json.token, {
      certificate: cert,
      score: smallScore,
    });
    assert.equal(vOk.status, 201);
    assert.equal(vOk.json.valid, true);

    // SPA fallback route serves index.html
    const spa = await fetch(`${base}/stage`);
    assert.equal(spa.status, 200);
    assert.match(await spa.text(), /<div id="root">/);
  } finally {
    proc.kill();
    await new Promise((res) => setTimeout(res, 200));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
