# Sprint components · 29 December 2026

Starting HEAD `ca47d5d2a1ac8631213c05156a1d066b5cb3b603` on the fork. Branch `codex/sprint-components`. All four parts ran in parallel. Only files under `sprint/` changed.

## Run locally

Use Node 24.11+ and a local PostgreSQL database. Export `DATABASE_URL` with a role that can create the four separate schemas. From each linked folder run `npm ci --workspaces=false` once. Each service binds to 127.0.0.1, supports `GET /health` and ships `openapi.json` with examples. Use a unique requestId for each new operation, including reads. Reuse it only for retries with the same taskId and employeeKey.

| Component | Start | Port | Clean test result |
|---|---|---:|---|
| [C1 Brake](brake/README.md) | `COMPANY_ID=demo npm start` | 4311 | 17/17 plus 1/1 PostgreSQL kill and restart |
| [C2 Context](context/README.md) | `npm start` | 4312 | 19/19 including PostgreSQL |
| [C3 Restart](restart/README.md) | `npm start` for example engine | 4313 | 12/12 on PostgreSQL and again on SQLite |
| [C4 Connectors](connectors/README.md) | `GATEWAY_PORT=5314 npm start` | 4314 | 58/58 including 8 parent tests, 48 stand-in cases and 2 integration tests |

Use only the port of an actual trusted local relay for GATEWAY_PORT. Run each service in an isolated environment accessible only to AI Control Center. The app must supply a fresh RUNNING decision before work and own authentication, authorization, audit, emergency stop, dispatch deduplication and spending. Treat ambiguity and unavailability as STOPPED. A replay returns a historical answer. Recheck authority before acting. All monetary counters use integer micro-USD.

## Verification and reuse

Fresh Git archives, Node 24.22.3, fresh installs and a disposable local PostgreSQL database. Ran `npm test` everywhere plus `npm run test:pg` in Brake. All TypeScript checks passed (`npm run check` in Restart, `npm run typecheck` elsewhere). All 20 documented example responses matched over HTTP. No unexpected failures or skipped tests. No whole-repository CI, live accounts, external actions or deployment.

| Part and commit | Unchanged | Adapted | New | Elapsed to commit |
|---|---:|---:|---:|---:|
| C1 `7889563a5` | 160 | 187 | 392 | 5m 10s |
| C2 `f87205000` | 455 | 30 | 826 | 4m 40s |
| C3 `029cca7f0` | 186 | 1 | 465 | 4m 50s |
| C4 `51d923eaa` | 4,172 | 28 | 404 | 5m 25s |

Physical TypeScript lines including tests, comments and blanks. Unchanged lines match ordered blocks in the corresponding upstream file (SequenceMatcher, autojunk off). Other lines in those files count as adapted. Separate modules count as new. C3 time includes coordination and database setup. Durations overlap and exclude final clean runs.

## Integration limits

- **Brake** retains the failure thresholds and unattended windows. The app supplies outcomes and limits in place of heartbeat queries and issue joins. It enforces caps during runs. One automatic run per task awaits settlement or human review.
- **Context** replaces the database and scheduler with checkpoint storage and a captured prompt. The app calls the model and submits the summary. Protected fields survive compaction. Full saves replace the state, so the caller must supply those facts.
- **Restart** uses Paperclip’s restart loop with a local process adapter. Run `node suite.ts` or append an executable and arguments. All ten scenarios passed. The faulty engine failed PV2 as expected with two charges. The suite simulates payments and stops at durable boundaries. It depends on the adapter’s ledger. [Excluded scenarios](restart/README.md#other-cases) need engine internals, infrastructure or overlapping coverage.
- **Connectors** uses all eight clients and [62 actions](connectors/actions.json). The app supplies the relay and approvals. No destructive operations are exposed. DataForSEO and Prospeo have only reads, so unsupported writes tested refusal. [Official references and read shapes](connectors/README.md#fixture-checks) cover the fixtures. Clean six-case times in ms were DataForSEO 395, Buttondown 291, folk 285, Eventbrite 244, Prospeo 278, Capsule CRM 240, EmailOctopus 234 and Kit 255. Each includes a forced timeout. Implementation was batched, so separate engineering times were not recorded.
