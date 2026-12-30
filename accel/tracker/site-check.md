# Visitor check demonstration

Branch codex/accel-site-check · tested source 74f32069282f18fd889ed553956b4f8a2d9c226c

Node 24.22.3 on Linux. Use npm ci --workspaces=false then npm start. See README.md for browser, control URL, output and token settings. POST approved pages and exact allowed hosts to /v1/site-checks per openapi.json. Read report.json and two PNGs per available page after success. All Arabic needs a native reader.

Clean offline npm test 4 passed, 0 failed. Two faulty pages, 26 planted faults detected, identical rule findings across two runs, two clean pages clear. Lighthouse first contentful paint ranges 220–322 ms on the English fixture and 185–270 ms on the Arabic fixture. Checked GET/HEAD restrictions, redirect rejection, robots, address policy, replay, auth, limits, restart, zero target hits on stop during a policy wait and active socket cancellation. Initial browser launch failed with TargetCloseError in the container. TEST_LOOPBACK alone kept the sandbox on and launch failed with a misconfigured SUID helper. Offline suite used TEST_DISABLE_SANDBOX=1 separately. Normal sandboxed launch, public networking and Windows unverified. System Chromium 156.0.8078.79 used after browser CDN 403 Domain forbidden.

Lighthouse 13.9.1 and Playwright 1.66.1 Apache-2.0, unchanged @axe-core/playwright 4.14.1 MPL-2.0. See THIRD_PARTY.md and lockfile. No upstream files adapted. 0 upstream source lines copied, 1,045 new TypeScript lines including shared harness. Packaged upstream test suites unavailable. Limited to first 50 allowed link checks, named actions, declared alternates, separate paint navigation and phone viewport. Up to five redirects with fresh checks. Unavailable pages receive individual findings. Tests cover a dropped connection between two successful pages, same-host and foreign redirects, robots denial after redirect, the redirect limit and zero requests to the second target on stop during a link delay.

Measured 12 minutes elapsed including shared work plus 3 minutes for review corrections. Estimated 6–10 development hours saved by reusing paint metrics, accessibility rules and browser control. Idle import RSS 64 MB. Sampled test process tree peak 1,147 MB including browser.

Blue Oak Model License 1.0.0 verified for the bundled dependencies. Supply THIRD_PARTY.md to all recipients. Commercial use permitted.

Claude can begin integration: yes

Branch tip 4e934f21a87460cd0d8d57802a97f1a8c4b5f2c5
