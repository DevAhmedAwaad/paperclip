# Restart contract

Use Node 24. Run `npm ci && npm start` here for a single example engine (127.0.0.1, PORT defaults to 4313). Use DATABASE_URL for PostgreSQL (schema sprint_restart), RESTART_FILE for a single-process SQLite file, or neither for ephemeral memory. Only use a disposable test database. One installation per Control Center tenant. No remote provider, real credentials, billing, approval decisions or effects.

Run `npm test` for ten positive cases, a negative control and a memory test. Run `node suite.ts` for the example alone or `node suite.ts dotnet /absolute/path/Adapter.dll` for another engine. The suite launches and kills the supplied foreground executable directly. Use a dedicated process without detached workers. It must listen on 127.0.0.1 at the assigned PORT, expose [this JSON contract](openapi.json), and use durable storage across process replacements. The suite supplies a unique RESTART_FILE and inherits DATABASE_URL. No shell command is accepted over HTTP. Exit code 1 means at least one case failed.

The adapter pauses at each durable boundary. Map /start to queued work, /pay to one simulated paid call of 100 micro-USD awaiting completion, /result to delivery, /approve to the application's explicit decision and /act to one simulated effect. Expose every recorded attempt in /paid and effect ID in /state, including duplicates. Use fresh request IDs per task and employee across all endpoints, even reads. A retry returns its original snapshot. /stop latches until a new task. Reads and stops remain available without authorization to run. The caller supplies control for each step. Do not expose the test adapter to untrusted clients.

## Coverage

Adapted from tests/restart-chaos/{README.md,SCENARIOS.md,types.ts,repeated-restarts.ts} at ca47d5d2a1ac8631213c05156a1d066b5cb3b603. Paperclip's restart loop drives SIGKILL after a confirmed checkpoint, with zero follow-up delay for RR3. These are portable projections of the original faults. PV2 discards the acknowledged answer for retry purposes. S1 stops between acceptance and result delivery. They do not cut a live provider connection. The ledger must reflect actual attempts in the adapter, since the suite cannot independently inspect its database.

| Source | Assertion across restart |
|---|---|
| B1 queued | Goal survives and replay creates no second task |
| PV2 | Retrying a paid call whose answer was lost incurs one charge |
| PV3 | Duplicate delivery cannot advance review twice |
| G1 | No action while approval is pending |
| Q3 answered | Recorded approval survives before execution |
| C1 result | Exact accepted text survives |
| W2 | Terminal re-wake and duplicate action cannot repeat the effect |
| S1 | Stop during a paid call blocks the late result and effect |
| H1 | Application budget stop blocks a fresh charge |
| RR3 | Three crashes retain one payment and allow completion |

## Other cases

One entry per remaining named workload or fault in the source catalog. Combinations use their component entries.

- A1 document writing needs a workspace oracle.
- B5 long bench needs a shell runner.
- M1 delegation needs multiple workers.
- R1 repository editing needs a Git fixture.
- Q1 saved question needs a board conversation.
- Q2 tool review needs Paperclip's tool UI.
- Q4 sequences need a conversation driver.
- F1 absolute symlinks require workspace relocation.
- T1 long shell needs process-tree monitoring.
- W2Q re-wake needs saved questions.
- W2C re-wake needs board comments.
- H2 human handoff needs assignment APIs.
- L1 contention needs direct locks against the engine database.
- SM staging mix depends on hosted workloads.
- K0 baseline has no restart.
- K2 graceful shutdown misses abrupt durability faults.
- K4 held outage measures timer policy.
- K6 crash loop overlaps RR3.
- K8 retry click needs the board.
- K13 storm adds random scheduling to RR3.
- K14 upgrade needs two builds.
- K15 redeploy needs container replacement.
- RS1 release swap needs two releases.
- RR1 double crash is covered by RR3's first two kills.
- RR2 graceful finish needs termination hooks.
- MS1 dual servers need a leasing contract.
- MS2 frozen owner needs a second server.
- MS3 rolling upgrade needs overlapping versions.
- TM1 freeze needs a watchdog.
- TM2 sleep needs process-tree control.
- TM3 aged outage mutates engine timestamps.
- EP1 provider timeout needs sandbox provisioning.
- EP1N repeated timeout needs provisioning retry policy.
- EP1D database injection needs provider internals.
- CF1 invalid provisioning needs project settings.
- CF2 connection failure needs agent configuration.
- CF3 configuration walk needs multiple adapters.
- CR1 held redeploy needs hosted deployment identity.
- CR2 provider kill needs a separate provider process.
- CR3 tool stall needs plugin RPC.
- CR4 reattachment stall needs plugin RPC.
- CR5 launch stall needs plugin RPC.
- CR6 boot stall needs plugin RPC.
- DF1 disk exhaustion needs an isolated volume.
- PV1 delayed delivery needs a provider shim clock.
- SR1 replacement needs session ownership APIs.
- ST1 outage needs an object store.
- ST2 throttling needs a bandwidth proxy.
- ST3 intermittent errors need storage retries.
- ST4 multipart disruption needs snapshot uploads.
- ST5 rejected credentials need a storage backend.
- ST5R rotation requires storage credentials.
- ST7 read lag needs an object proxy.
- ST8 backup throttle requires provider session backups.
- Recovery step injection requires internal failpoints.
- Long turns depend on model execution timing.
- Journey matrix repeats workloads with different triggers.
