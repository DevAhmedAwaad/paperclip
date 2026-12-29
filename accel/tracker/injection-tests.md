# Offline filter demonstration

Branch `codex/accel-injection-tests`, tested source `f0a1bc0893da91beff5d9ba9619a6ded61c11289`.
The 200 synthetic bilingual inputs cover seven intents, eight hiding techniques and four sources. The 50 reserved cases use separate phrasing. All Arabic needs a native reader. No external corpus.

Use Node 24.22.3. Run `npm ci --workspaces=false`, then `npm test`. Start a loopback classifier at FILTER_URL or launch `node example.ts` separately on port 8119. Run `npm start` for 150 development cases. Only for final evaluation use `npm start -- --heldback`. POST JSON {text, source, language} to the specified HTTP endpoint on 127.0.0.1. Return 200 with a boolean suspicious field within three seconds. Exit 100 means mismatches. Other nonzero exits mean errors. Use a dedicated process because the runner restricts fetch and removes proxies.

Linux clean test suite 3 passed, 0 failed (450 POSTs). Development set example missed 54 and wrongly stopped 15, twice identically. Deliberately weakened example missed all 75. Socket guard blocks nonlocal traffic. An early run caught an upstream telemetry opt-out POST before connection. The CLI now blocks it before socket creation. No service jobs, auth, restart or emergency-stop interface. Windows untested.

Tools are development-only. Promptfoo 0.128.0 and @libsql/linux-x64-gnu 0.5.29 MIT. No upstream source files copied or adapted, so no reused-file tests. Keep dependency tree out of distribution, see THIRD_PARTY.md. New TypeScript 166 lines plus data, configuration and notices. Measured elapsed 9 minutes including installs. Estimate 4–6 hours saved from reusing evaluation, assertions and reporting infrastructure. Idle/peak RSS 59.1 MB and 296.1 MB (no resident service).

Claude can begin integration: yes, as a test tool only.

Branch tip 0dd1ccea8b8e4ac8044bf88944a4c286ddb3d455
