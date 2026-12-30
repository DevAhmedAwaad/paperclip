# Recording demonstration

Branch codex/accel-recorder · tested code a0f9d8541f0c6c123809c95c6fcd51b62a2ad24f

Linux clean archive, Node 24, Playwright 1.66.1 (Apache-2.0), system Chromium 156.0.8078.79. Browser CDN returned 403 Domain forbidden. Windows untested. Three tests passed, zero failed. Earlier navigation timeout fixed by separating navigation and selector limits. Repeated RTL script yielded identical PNG hashes and timing. Pixel scan, pointer, scroll, LTR, missing selector, foreign host, stop during wait, limits, credentials, replay and crash recovery covered. All Arabic needs a native reader.

Run npm ci --workspaces=false then npm start with README settings. POST /v1/recordings with both headers and an approved demo script. See openapi.json and npm test. Static top-level demos only, simple tag/class/ID selectors, up to five checked redirects. Isolated tests used TEST_DISABLE_SANDBOX=1 after the sandbox probe failed with a misconfigured SUID helper. Default sandbox on. Verified host-only session cookies, same-origin authorization, isolation between jobs, allowed and refused redirects and zero target hits on redirect stop. Test service lifecycle uses a synthetic handler. Published packages reused without source edits. Upstream suites unavailable in tarballs. TypeScript lines 797 new, 0 copied or adapted from upstream. Measured elapsed 9 minutes including shared service work plus 2 minutes for review corrections. Estimated 5–8 hours saved from reusable browser automation, screenshots and local regression fixtures. Idle import RSS 123 MB. Peak sampled test tree including browser 998 MB.

Blue Oak Model License 1.0.0 verified for the bundled dependencies. Supply THIRD_PARTY.md to all recipients. Commercial use permitted.

Claude can begin integration: yes

Branch tip a7698c61c9066cf2f07c055261808b046cebe4cf
