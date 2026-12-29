# Visitor check demonstration

Branch codex/accel-site-check · tested source 30f84a9f3b70df185f158a3bf671f2d8dd50aa7e

Node 24.22.3 on Linux. Use npm ci --workspaces=false then npm start. See README.md for browser, control URL, output and token settings. POST approved pages and exact allowed hosts to /v1/site-checks per openapi.json. Read report.json and two PNGs per page after success. All Arabic needs a native reader.

Clean offline npm test 3 passed, 0 failed. Two faulty pages, 26 planted faults detected, identical rule findings across two runs, two clean pages clear. Lighthouse first contentful paint ranges 107–503 ms on the English fixture and 175–199 ms on the Arabic fixture. Checked GET/HEAD restrictions, redirect rejection, robots, address policy, replay, auth, limits, restart, zero target hits on stop during a policy wait and active socket cancellation. Initial browser launch failed with TargetCloseError in the container. Test mode uses unsandboxed loopback fixtures. Normal sandboxed launch, public networking and Windows unverified. System Chromium 156.0.8078.79 used after browser CDN 403 Domain forbidden.

Lighthouse 13.9.1 and Playwright 1.66.1 Apache-2.0, unchanged @axe-core/playwright 4.14.1 MPL-2.0. See THIRD_PARTY.md and lockfile. No upstream files adapted. 0 upstream source lines copied, 875 new TypeScript lines including shared harness. Packaged upstream test suites unavailable. Limited to first 50 allowed link checks, named actions, declared alternates, separate paint navigation and phone viewport. All redirects denied.

Measured 12 minutes elapsed including shared work. Estimated 6–10 development hours saved by reusing paint metrics, accessibility rules and browser control. Idle import RSS 64 MB. Sampled test process tree peak 1,147 MB including browser.

BLOCKED for distribution. Playwright Core includes Blue Oak 1.0.0 code outside the approved licences. No binaries distributed.

Claude can begin integration: no

Branch tip 7c65b32d8a1b3754e2501a4e4c0b62f53fa6c315
