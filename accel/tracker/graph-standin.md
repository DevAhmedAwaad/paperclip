# Mail and calendar demonstration

Branch codex/accel-graph-standin · tested code 2f8decd1b362722c4a8ed1a37cc011b44f45ed4e

Claude can begin integration: yes

Use Node 24, npm ci --workspaces=false then npm start. Point local test clients at http://127.0.0.1:4318, request a fake token and use X-Fault as documented in DIFFERENCES.md. Use POST `/_inbox` for raw MIME replies. List, delta and raw bytes verified for replies and delivery reports, including folded Arabic, parent IDs and recipient details. Restart between runs. One in-memory mailbox and UTC calendar, no forwarding, synthetic delivery failures, simplified MIME and delta behavior. No requestId or stop contract applies. All Arabic needs a native reader.

Clean Linux npm test passed 8/8 including process kill mid-body, expiry, permissions, mixed MIME bytes, draft and direct delivery, paging, delta replay, calendar changes, limits and faults. An earlier run failed 1/7 due to a race before the incomplete request arrived. The test now waits for receipt. Windows untested. Test process RSS 63.5 MiB idle, 93.9 MiB peak, excludes restart child.

Reviewed dotnet/dev-proxy 5dc1486963a336b19e7831a8ea43cbe35329c3c1 (MIT). No reused source tests. TypeScript lines 0 unchanged, 0 adapted, 699 new. Measured work 222 s plus 1 minute for review corrections. Estimated 4 hours saved by providing a scripted fault target and regression tests for both APIs.

Branch tip df2612cde7b66d11b3ffaae4f750f24d4d41a0f9
