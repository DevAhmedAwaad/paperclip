# Recording demonstration

Branch codex/accel-recorder · tested code fb063106dc032481ff33279f5fa13af298c03f7a

Linux clean archive, Node 24, Playwright 1.66.1 (Apache-2.0), system Chromium 156.0.8078.79. Browser CDN returned 403 Domain forbidden. Windows untested. Two tests passed, zero failed. Earlier navigation timeout fixed by separating navigation and selector limits. Repeated RTL script yielded identical PNG hashes and timing. Pixel scan, pointer, scroll, LTR, missing selector, foreign host, stop during wait, limits, credentials, replay and crash recovery covered. All Arabic needs a native reader.

Run npm ci --workspaces=false then npm start with README settings. POST /v1/recordings with both headers and an approved demo script. See openapi.json and npm test. Static top-level demos only, simple tag/class/ID selectors, no redirects. Test service lifecycle uses a synthetic handler. Published packages reused without source edits. Upstream suites unavailable in tarballs. TypeScript lines 641 new, 0 copied or adapted from upstream. Measured elapsed 9 minutes including shared service work. Estimated 5–8 hours saved from reusable browser automation, screenshots and local regression fixtures. Idle import RSS 123 MB. Peak sampled test tree including browser 998 MB.

BLOCKED for distribution. Playwright bundles minimatch 11.0.10 and @isaacs/nonrecursive-glob-match 1.1.0 under Blue Oak 1.0.0 outside the permitted list. No binaries included. See THIRD_PARTY.md.

Claude can begin integration: no

Branch tip f693905e6fe4d08279eecc0de05f7ce97441699c
