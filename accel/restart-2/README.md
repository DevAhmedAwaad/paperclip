# Durable-boundary fault suite

From this directory on Node 24.22.3, run `npm ci --workspaces=false` and `npm start` for the example. Run `npm test` for all 56 combinations. Eight isolated runs share wall time during the 30-second interruption, each with its own disposable file. Budget memory for eight engines and briefly two processes per run. The example imports the original engine and store unchanged. A module resolution hook substitutes a frozen empty object for the unused network driver. Only local SQLite runs.

Each case replays a payment with the same ID, delivers mixed text, approves, repeats an effect, checks exact IDs and snapshots, and tries work after a stop both before payment and after approval. All Arabic needs a native reader.

| Event | Verification |
| --- | --- |
| kill | Terminate the embedded database process after writing the row and before COMMIT. Reopen the file and recover the queued task. |
| outage | The embedded database and HTTP adapter share a process. Terminate both for at least 30 real seconds, probe three times and recover. |
| full | Set SQLite's page limit and force another allocation inside the transaction. Require native SQLITE_FULL (13), HTTP 503 and successful recovery. The host disk stays available. |
| drop | Wait for a successful commit in the engine, then destroy the socket before headers. Observe waiting state before retry. |
| forward and backward | Move Date.now in the child one day either way, pay and reset before replay. The example does not consult time. No changes to host clocks. |
| pause | Suspend a handler before entering the store. A second process completes the same request on the shared file. Repeat with a stop from the second process before release. |

Each negative example uses the upstream duplicate-charge defect only following its own recorded fault. A temporary marker survives process death. Nothing in the payment payload identifies the case. The test checks the exact failing set for each variant. Other failures, including missing fault acknowledgements, fail the run.

## Connecting another engine

Run `npm start -- ./adapter.ts` with a trusted local module exporting `start(root, variant)` matching [rig.ts](rig.ts). Return a fresh foreground process for each launch. Reuse the disposable database under root for restarts and peers. Implement [the original HTTP interface](../../sprint/restart/openapi.json), keep IDs and expose every simulated attempt. The suite relies on truthful ledgers. Never use live providers. The module maps post(route, body) to HTTP and returns {status, body}. Disconnected calls reject with the corresponding fetch error.

Fault injection requires an out-of-band test controller since the HTTP contract has no database or clock controls. Use [engine.ts](engine.ts) as the event protocol example. mode(name) acknowledges arming a fault or resetting with an empty string and returns {mode, jump, peak} in milliseconds and KiB. message() observes the next full, committed or paused event. stop() terminates the fixture including storage and exited resolves on process death. idle is RSS bytes. Keep fault controls off the network. This harness is for trusted local tests only.
