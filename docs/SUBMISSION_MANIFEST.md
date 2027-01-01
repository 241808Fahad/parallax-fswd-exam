# PARALLAX: Final Submission Manifest

Include in the submission ZIP (named `<RollNumber>.zip`):

## Source Code
- `src/geometry.ts` — Tower coordinates, 4-screen projections, score validation, ray lookup, cube removal preview, placement enumeration, Salt Wall & Caretaker's Experiment.
- `src/choreography.ts` — Simultaneous movement, trajectory collision detection, stall simulation, guaranteed continuation counts, Manhattan-greedy policy.
- `src/visibility.ts` — Session-intact splitting, 3-way lighting model comparison, 5-band calibration, worst-session analysis, deployed agreement check.
- `src/planner.ts` — Performance cost (`[energy, loss]`), exact minimax policy & certificate generator, minimum cue edit search.
- `src/verifier.ts` — Standalone independent certificate verifier (zero imports from planner/choreography).
- `src/main.ts` — NestJS API with JWT auth, DTO validation, Prometheus metrics, and Modules 2–5 endpoints.
- `src/show.ts` — Show state machine, RBAC, and command validation.
- `src/stage.ts` — Baseline stage logic and deployed lighting model.
- `src/store.ts` — TypeORM/PostgreSQL/SQLite persistence, advisory & pessimistic locking, versioned Redis cache isolation, full-command idempotency.
- `web/index.html`, `web/main.jsx`, `web/style.css` — React 19 + Redux Toolkit + Bootstrap 5 console.

## Tests
- `tests/studio.test.cjs` (8 baseline tests)
- `tests/geometry.test.cjs` (5 Module 2 tests)
- `tests/choreography.test.cjs` (4 Module 3 tests)
- `tests/visibility.test.cjs` (2 Module 4 tests)
- `tests/planner.test.cjs` (3 Module 5 tests)
- `tests/exam-suite.test.cjs` (12 Module 10 edge-case & integration tests)
- `tests/integration.test.cjs` (5 audit-fix & live NestJS E2E HTTP integration tests)
- **Total**: **39/39 passing tests**

## Data, Scripts & Operations
- `data/orbit.json`, `data/tide.json`, `data/premiere.json`, `data/encore.json`, `data/studio.json`, `data/model.json`
- `scripts/*.cjs`
- `compose.yaml`, `Dockerfile`, `.github/`, `package.json`, `package-lock.json`, `tsconfig.json`
- `ops/nginx.conf`, `ops/prometheus.yml`, `ops/alerts.yml`, `ops/board.json`, `ops/dashboard.yml`, `ops/datasource.yml`, `ops/schema.sql`, `ops/release.sh`, `ops/Parallax.postman_collection.json`

## Documentation
- `README.md`
- `docs/OPERATIONS_GUIDE.md`
- `docs/CRITIC_REPORT.md`
- `docs/SUBMISSION_MANIFEST.md`

## Excluded from ZIP (per Examination Instructions)
- `node_modules/`
- `dist/`
- `public/`
- `.env` (secrets/credentials)
- `*.sqlite`
