# PARALLAX: Critic's Report & Engineering Decisions

## 1. Tower Geometry & Caretaker's Experiment
- **Projections**: East (`x + 3z`), West (`y + 3z`), Roof (`x + 3y`), and Salt Wall (`x + y + 5z`).
- **Caretaker's Experiment**: Home `[0, 2, 16]` (wall `[0, 2, 8]`), seal `[0, 1, 2]`. Moving A → `3` yields `[1, 2, 8]`, whose two-beat union `[0, 1, 2, 8]` breaches the seal. If A stalls at `0`, the wall remains `[0, 2, 8]` with no breach. Thus the operator's receipt (`outcome = -1` vs `0`) is required evidence to interpret a photograph.

## 2. Visibility Modelling (`src/visibility.ts`)
- Sessions kept intact: `1..75` (fit, 1,500 rows), `76..90` (selection, 300 rows), `1..90` (refit, 1,800 rows), `91..140` (final test, 1,000 rows).
- Compares constant training positive fraction, logistic regression (`linearFeatures`), and interaction logistic regression (`interactionFeatures`).
- Evaluates Brier score across 5 equal-width calibration bands `[0,0.2)` through `[0.8,1.0]` with explicit `empty` flags, and identifies the worst-performing evaluation session.
- Offline logistic regression refit on `1..90` matches the deployed `stage.ts` `probability` function within `1e-12`.

## 3. Exact Decision & Independent Verifier (`src/planner.ts`, `src/verifier.ts`)
- Minimax optimization over `[energy, loss]` (horizontal = 1, vertical = 2, wait = 0, full energy charged on stall; `loss = roundHalfUp(1000 * (1 - p))`) across all permitted stalls, breaking ties lexicographically by target cell numbers.
- `src/verifier.ts` does **not** import `src/choreography.ts` or `src/planner.ts`. It independently recomputes projections, collisions, Salt Wall breaches, cues, energy, loss, and node values, rejecting missing branches, cycles, premature closings, and value mismatches.

## 4. Key Engineering Decisions
1. **Versioned Redis Cache Keys (`src/store.ts`)**: Separated live cache key (`show:<id>`, TTL 20s, invalidated on commit) from historical keys (`show:<id>:v:<cut>`, TTL 300s) so reading `?at=2` can never poison the live view.
2. **Full-Command Idempotency (`src/store.ts`)**: Compares the full validated command JSON payload and returns the original accepted snapshot (`prev.snapshot`) on identical retries, rejecting conflicting payload reuses with HTTP `409 Conflict`.
3. **Single-Process SQLite + Distributed PostgreSQL/Redis**: Retained the repository's dual-mode TypeORM configuration for rapid local testing while preserving PostgreSQL advisory + pessimistic write locking in production Compose deployments.

## 5. Verification Evidence
- Automated tests: **39/39 passing** (`node --test tests/*.test.cjs`), including live NestJS E2E HTTP integration tests (`tests/integration.test.cjs`).
- Static checks: Prettier and `tsc --noEmit` passing with 0 errors.
- Frontend build: Vite production bundle clean (`public/`), with React Router views (`/stage`, `/score`, `/policy`, `/journal`), URL-synced show/version state, ray lookup, cube removal preview, and printable report.
- Starter bugs fixed during final audit: exact cue mask equality (missing + extra), Manhattan step validation (no row/column wrapping), trajectory midpoint collisions, two-beat Salt Wall union breach detection, fresh-mark contrast & actual-moved focus, label- & fault-preserving memo keys in `recommend`, strict `verifier.ts` geometry/state checks, action-specific DTO validation in `show.ts`, canonical idempotency + bounded PostgreSQL `lock_timeout` in `store.ts`, `gallery.cjs` exact mask matching, `replay.cjs` snapshot divergence checking, and `load.cjs` 100-warmup + 1,000-op / 20-client / 100-decision benchmark.
