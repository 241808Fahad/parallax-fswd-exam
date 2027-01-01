const fs = require("node:fs");
const { opening, view, decide } = require("../dist/show");

const file = process.argv[2];
if (!file)
  throw Error("Usage: node scripts/replay.cjs <journal.json> [version]");
const events = JSON.parse(fs.readFileSync(file, "utf8"));
const at =
  process.argv[3] === undefined ? events.length : Number(process.argv[3]);
if (!Number.isInteger(at) || at < 0 || at > events.length)
  throw Error("Unknown decision");

let state = opening();
let divergence = null;
for (const e of events.slice(0, at)) {
  if (e.version !== state.version + 1)
    throw Error(
      `Unexpected version order: expected ${state.version + 1}, got ${e.version}`,
    );
  state = decide(state, e.command, e.actor);
  if (e.snapshot) {
    const expected = JSON.stringify(e.snapshot);
    const actual = JSON.stringify(state);
    if (expected !== actual && !divergence) {
      divergence = {
        version: e.version,
        stored: e.snapshot,
        recomputed: state,
      };
    }
  }
}

const out = view(state);
if (divergence) {
  console.error(
    JSON.stringify({ match: false, earliestDivergence: divergence }, null, 2),
  );
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ match: true, version: at, ...out }, null, 2));
}
