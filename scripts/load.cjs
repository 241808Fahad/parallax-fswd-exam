const os = require("node:os");
const { login, request } = require("./rehearsal.cjs");

async function run() {
  const directorToken = await login("director");
  const criticToken = await login("critic");
  const warmupCount = 100;
  const totalOps = 1000;
  const concurrency = 20;
  const decisionOps = 100; // open 100 independent shows
  const seed = Number(process.env.SEED || 42);
  const runTag = "load-" + seed + "-" + Date.now();

  // Warmup: 100 reads
  for (let i = 0; i < warmupCount; i++) {
    await request("api/show/citadel", criticToken);
  }

  const readSamples = [];
  const writeSamples = [];
  const nodes = {};
  let failed = 0;
  let acceptedDecisions = 0;
  const base = process.env.BASE_URL || "http://127.0.0.1:3000";

  const ops = Array.from({ length: totalOps }, (_, i) => ({
    type: i < decisionOps ? "open" : "read",
    show: i < decisionOps ? `${runTag}-${i}` : "citadel",
  }));

  const startAll = performance.now();
  let cursor = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (cursor < ops.length) {
        const op = ops[cursor++];
        const t0 = performance.now();
        try {
          const res = await fetch(base + "/api/show/" + op.show, {
            method: op.type === "open" ? "POST" : "GET",
            headers: {
              "Content-Type": "application/json",
              Authorization:
                "Bearer " + (op.type === "open" ? directorToken : criticToken),
            },
            body:
              op.type === "open"
                ? JSON.stringify({
                    action: "open",
                    version: 0,
                    key: `k-${op.show}`,
                  })
                : undefined,
          });
          const node = res.headers.get("x-node") || "unknown";
          nodes[node] = (nodes[node] || 0) + 1;
          await res.json();
          const dt = performance.now() - t0;
          if (!res.ok) {
            failed++;
          } else if (op.type === "open") {
            acceptedDecisions++;
            writeSamples.push(dt);
          } else {
            readSamples.push(dt);
          }
        } catch {
          failed++;
        }
      }
    }),
  );
  const elapsedSec = (performance.now() - startAll) / 1000;
  const pct = (arr, q) => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return Number(s[Math.ceil(s.length * q) - 1].toFixed(2));
  };

  console.log(
    JSON.stringify(
      {
        hardware: {
          cpus: os.cpus().length,
          model: os.cpus()[0]?.model,
          totalMemMB: Math.round(os.totalmem() / 1024 / 1024),
        },
        seed,
        warmupCount,
        totalOps,
        concurrency,
        requestMix: { reads: totalOps - decisionOps, decisions: decisionOps },
        acceptedDecisions,
        failed,
        errorRatePct: Number(((failed / totalOps) * 100).toFixed(3)),
        throughputOpsPerSec: Number((totalOps / elapsedSec).toFixed(2)),
        reads: {
          count: readSamples.length,
          p50ms: pct(readSamples, 0.5),
          p95ms: pct(readSamples, 0.95),
        },
        decisions: {
          count: writeSamples.length,
          p50ms: pct(writeSamples, 0.5),
          p95ms: pct(writeSamples, 0.95),
        },
        nodeDistribution: nodes,
      },
      null,
      2,
    ),
  );
  if (failed / totalOps >= 0.01) process.exitCode = 1;
}
run();
