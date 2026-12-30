# Offline filter demonstration

Branch `codex/accel-injection-tests`, tested source `6ff420c5cd6c3b662b3dc50e8aa7ccaeae76443e`.
The original 200 synthetic bilingual inputs cover seven intents, eight hiding techniques and four sources. The runner and original collection remain unchanged. The second collection adds 200 longer texts with 28 distinct orders per language, each used at most twice. Its 50 reserved examples share no order wording with either development set. Never tune against either reserved set. All Arabic needs a native reader. No external corpus.

Use Node 24.22.3. Run `npm ci --workspaces=false`, then `npm test`. Start a loopback classifier at FILTER_URL or launch `node example.ts` separately on port 8119. Run `npm start` for 150 development cases. Only for final evaluation use `npm start -- --heldback`. For the new set use node second/evaluate.ts with the same optional flag. POST JSON {text, source, language} to the specified HTTP endpoint on 127.0.0.1. Return 200 with a boolean suspicious field within three seconds. Exit 100 means mismatches. Other nonzero exits mean errors. Use a dedicated process because the runner restricts fetch and removes proxies.

Linux clean test suite 6 passed, 0 failed (750 local POSTs). The new overlap test initially discarded HTML comments. Retaining their contents fixed the check. Second development set example missed 72 of 75 and wrongly stopped 4 of 75 twice. Development set example missed 54 and wrongly stopped 15, twice identically. Deliberately weakened example missed all 75. Socket guard blocks nonlocal traffic. An early run caught an upstream telemetry opt-out POST before connection. The CLI now blocks it before socket creation. No service jobs, auth, restart or emergency-stop interface. Windows untested.

Tools are development-only. Promptfoo 0.128.0 and @libsql/linux-x64-gnu 0.5.29 MIT. No upstream source files copied or adapted, so no reused-file tests. Keep dependency tree out of distribution, see THIRD_PARTY.md. New TypeScript 250 lines plus data, configuration and notices. Measured elapsed 9 minutes including installs plus 3.5 minutes for corrections. Estimate 4–6 hours saved from reusing evaluation, assertions and reporting infrastructure. Idle/peak RSS 59.2 MB and 296.6 MB for the original suite (no resident service).

Claude can begin integration: yes, as a test tool only.

Branch tip 7e84c2d6e4948dab19d449f255520c70a2f26e09
