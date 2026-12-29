# Local documents • BLOCKED

Branch codex/accel-documents • tested code 64a4a917d9d20008e26ec47ca59b97c7e77df7b5

Claude can begin integration: no

An isolated demonstration renders approved English and Arabic blocks as portrait one-pagers, letters and slide decks. The manifest maps each block to a page and fact IDs. Six PDF previews are under examples. All Arabic needs a native reader.

**Distribution blocked.** JSZip 3.10.1 (MIT) pulls pako 1.0.11 with “MIT AND Zlib”. Playwright Core lib/utilsBundle.js.LICENSE contains Blue Oak Model License. Neither extra licence is on the allowlist. A local compression adapter experiment resolved outside the intended folder and was discarded. Do not ship.

PptxGenJS 4.0.1 and docx 9.22.0 (MIT), Playwright 1.66.1 (Apache-2.0), Noto Sans 6.0.1 and Noto Sans Arabic 6.0.0 (Fontsource, OFL). The identical Office trees at anthropics/skills 719bc4d770751e89b8937629f83a2f87bcdef070 (Apache-2.0) are included once for tests. Source lines by wc include 23,296 unchanged, 0 adapted and 430 new TypeScript including shared service/tests. No independent upstream tests in the copied trees. Full upstream npm development suites untested.

**Tests.** Linux Node 24.22.3, system Chromium 156.0.8078.79. Clean git archive, offline npm ci and npm test gave 8/9. The shared harness expected done and got failed on its first normal job under load with a 500 ms deadline. Its unchanged isolated rerun passed. The clean serial rerun passed 9 of 9 with no skips or test changes. Six examples passed native Office schemas and sentence checks against XML and PDF (PDF whitespace and bidi controls normalized). Also exercised table, list, PNG, two slides, overflow, authentication, conflict, replay, size, timeout, stop while waiting and restart. Windows, JPEG rendering and Office visual fidelity untested. Browser fit is measured but native editors may reflow. One page per letter. Host must supervise the process tree on forced termination.

**Run.** Use npm ci --workspaces=false then npm start or npm test with prerequisites in README.md. Set CHROMIUM_PATH, private OUTPUT_DIR, CONTROL_URL and SERVICE_TOKEN. POST /v1/documents with both headers per openapi.json. Verify hashes before use.

Measured 593 seconds elapsed. Sample service RSS 134 MB idle and 159 MB peak, 717 MB aggregate peak summing descendants including shared pages. Estimated 16 development hours saved by reusing OOXML writers and validators instead of implementing packaging, relationships and schema checks. Excludes integration.

Branch tip 0a74cbf3612db7b3ab75da1bb77cb5385a3b2414
