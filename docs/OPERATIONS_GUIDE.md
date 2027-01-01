# PARALLAX: Operations Guide

## 1. Local Single-Process Launch (Development)
```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npm.cmd run check
npm.cmd start
```
Open `http://127.0.0.1:3000/` in three browser profiles:
- `director` / `director-local`
- `operator` / `operator-local`
- `critic` / `critic-local`

For **The Ferryman** (`data/tide.json`):
```powershell
$env:SCORE="tide"
$env:DB_FILE="tide.sqlite"
npm.cmd start
```

## 2. Distributed Deployment (Docker Compose)
```powershell
node scripts/setup.cjs
docker build -t parallax:local .
docker compose up --no-build -d --wait
docker compose ps
```
Endpoints:
- Application (NGINX Load Balancer): `http://127.0.0.1:8080/`
- Prometheus: `http://127.0.0.1:9090/`
- Grafana: `http://127.0.0.1:3100/` (`admin` / `GRAFANA_PASSWORD` from `.env`)

## 3. Rehearsal, Replay, Load & Lighting Commands
```powershell
npm.cmd run train
npm.cmd run evaluate
npm.cmd run smoke
node scripts/field.cjs data/premiere.json premiere
node scripts/replay.cjs exports/premiere.json 3
node scripts/replay.cjs exports/premiere.json
npm.cmd run load
```

## 4. Alerts & Incident Response
Defined in `ops/alerts.yml`:
1. **`LossOfRedundancy`** (critical): `count(up{job="parallax"} == 1) < 2` for `15s`.
   - **Action**: Inspect `docker compose ps` and replica logs; restart stopped replica (`east` or `west`).
   - **Recovery**: `count(up{job="parallax"} == 1) == 2`.
2. **`DegradedUserExperience`** (warning): `p95` HTTP latency `> 500ms` over `1m` for `30s`.
   - **Action**: Check Redis cache hit ratio, PostgreSQL advisory/row locks, and container resource usage.
   - **Recovery**: `p95 <= 500ms`.

## 5. Rollback Procedure
Re-deploy the previous immutable image digest via `IMAGE=<previous-digest> docker compose up --no-build -d --wait`, confirm `/health`, and verify existing journal records via `scripts/replay.cjs`.
