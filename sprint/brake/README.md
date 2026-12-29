# Automatic work brake

Use Node 24.11 or later. From this folder run `npm ci --workspaces=false` once.
With `DATABASE_URL` pointing to PostgreSQL, run `npm start`. The role needs
to create and use schema `sprint_brake`. The service binds to 127.0.0.1 on
`PORT` (4311 by default). Use `BRAKE_MEMORY=1 npm start` with DATABASE_URL
unset for disposable local tests. GET /health checks process liveness only.

## Control Center contract

Run in a trusted local environment with a single Control Center as caller.
Loopback provides no protection from other local processes. Set a distinct
`COMPANY_ID` per company at startup (default `default`). All tasks in that
company share a brake. Each task's counters survive employee reassignment.

See [openapi.json](openapi.json) for example JSON. Use a fresh company-wide
requestId for each POST across routes. Reusing one replays the original
receipt, including a denial or stale snapshot. Receipts persist indefinitely.
A retry never authorizes a second dispatch. Control Center owns dispatch
deduplication, money, permissions, stop and audit. Recheck those controls
before acting even on a replay. Treat transport errors and unclear answers
as STOPPED.

1. POST /start reserves one run. Pass a current `control: "RUNNING"` decision
   from the application. Everything else denies admission, including for
   people. Only `allowed: true` grants the slot. Keep the returned runId
   (the start requestId). Use `origin: "person"` only for an explicit human
   start, which bypasses this brake and resets unattended totals. Use
   `automatic` or `restart` with all five application limits otherwise.
2. POST /report once for each accepted run, including interrupted runs
   (failed), with its runId, original task and employee. Report actual
   nonnegative integer usage including whole micro-dollars. Tokens include
   cached tokens. Reporting works during stops to reconcile prior work.
   Unreported runs hold further automatic starts on that task until reported
   or reviewed. Late reports for a previous review period do not change new
   counters. A second report with a new requestId receives HTTP 409.
3. POST /state for a fresh summary. The company state, task stop reason
   and control decision are separate. Neither this call nor /report grants
   a start.

## Policy and extraction

The application classifies origin and outcomes in place of Paperclip SQL
joins, retry classification and heartbeat callbacks. All reported automatic
failures count, including failures after setup. The latest 500 outcomes in
ten minutes trip at 80% failures over at least 12 runs or five consecutive
provider refusals. After two minutes one probe can start. A failed probe
waits another minute, an unreported probe expires after ten minutes for
other tasks. A successful probe allows 2, 4, 8, 16, 32 then 64 starts per
minute before full release. Silence alone cannot clear a pause.

Automatic admissions count as runs even if cancelled. Restarts also count
as runs. Steps, tokens and microUsd accrue on report. The application must
enforce spend and usage during a run. Reaching a limit stops subsequent
automatic starts. Limits can tighten until the next personal start. The
original six and 24 hour windows additionally bound repeated work, with
cached tokens weighted only for Paperclip's restart-token threshold.
The database lock serializes company decisions and stores each receipt
atomically with the change. No scheduler, issue updates, provider calls,
activity log or budget decisions run here.

Run `npm test` and `npm run typecheck`. Run `npm run test:pg` with a disposable
DATABASE_URL for a real kill, restart and cross-process replay test. It
leaves an isolated random company in the test database. Source tests tied
to Paperclip's heartbeat, UI notices and workflow recovery need that host.
The local tests reuse its window assertions and simulated overnight loop.
