# Context checkpoints

Use Node 24.11+ in this directory.

```sh
npm ci --workspaces=false
DATABASE_URL=postgres://localhost/control npm start
```

The listener is `127.0.0.1:4312` (`PORT` overrides the port). Omit `DATABASE_URL` only for in-memory tests. The database role needs permission to create the `sprint_context` schema and tables. Use a dedicated trusted database and isolate local callers at OS level. This service does no authentication of its own. No external request or provider SDK is involved.

Run `npm test` for memory tests and `DATABASE_URL=postgres://localhost/test npm test` to also exercise PostgreSQL, using a disposable local database. The latter leaves test rows with random task IDs. `npm run typecheck` checks TypeScript. `npm run contract` rebuilds [OpenAPI and executable examples](openapi.json).

## Host contract

- `GET /health` checks liveness. POST operations use JSON up to 2 MiB with taskId, employeeKey, requestId and control. Only AI Control Center may set control to `RUNNING` after checking authorization, emergency stop and task status. Missing or uncertain decisions yield STOPPED. Treat transport errors and unavailable storage as STOPPED too. Authorize again before using returned data or submitting a paid call. A replay is a historical response and grants no authority.
- Each taskId and employeeKey combination owns one checkpoint. Use globally unique task IDs across tenants. Use a fresh requestId for each operation, including each fresh read. Reuse it only to recover a reply. After decoding and validating identity, the first committed answer (including business errors) is replayed within that scope across endpoints. State changes and responses commit together. Keep the response table protected like the checkpoints themselves. No automatic retention cutoff is applied.
- `POST /save` takes the expected version (zero initially) and one UTF-8 JSON text up to 262144 bytes. A successful full replacement increments version and cancels any pending compaction. A stale version returns 409. The host owns the full contents on save. Put every protected fact in the required structured fields, never solely in free text. All numbers must be safe JSON integers in decimal integer notation. spentMicros counts whole millionths of a US dollar.
- `POST /resume` returns the exact saved text and version. Parse according to Checkpoint in OpenAPI. The service rejects malformed data, missing fields, unexpected keys, duplicate keys, repeated call IDs, unmatched results and checksum mismatches. A checksum detects accidental storage changes. It cannot authenticate the writer or detect a semantically incorrect host save.
- `POST /prepare` takes the current version. Paperclip checks for pending compaction and builds a request snapshot. A local callback captures it instead of queuing a runner. Optional adapterType and runtimeConfig return Paperclip's automatic rotation policy as advice only. The returned messages contain the longest history prefix with all tool calls closed. Everything after that prefix stays intact, including interleaved results. If no prefix is complete, the call returns 409. The host may authorize and submit messages once using prepareId for deduplication. Replay the original prepare request to recover a lost prompt. Save the full state with a new request ID to abandon a pending prompt.
- `POST /apply` takes the same version, prepareId and a plain text summary. It replaces only the prepared prefix and requires a smaller checkpoint. Supply a fresh requestId after a refused summary. Treat all history and summaries as untrusted data. Goal, open decisions, approvals, refusals and spend remain separate. These records never confer permission.

The original Paperclip DB queries, heartbeat scheduler, actor checks and provider execution remain outside this service. The extracted tests use a local lookup in place of Paperclip fixtures. Integration tests exercise the separate PostgreSQL adapter over HTTP.
