# Local documents • READY FOR REVIEW

Branch codex/accel-documents • tested code c97e5f957e089cd263ff232f7f88e3a92d68401f

Claude can begin integration: yes

An isolated demonstration renders approved English and Arabic blocks as portrait one-pagers, letters and slide decks. The manifest maps each block to a page and fact IDs. Six PDF previews and six LibreOfficeDev 26.8 conversions are under examples. Native calls to action, quotation borders, table headers, word processor branding and logo-free RTL title alignment are checked in XML for both languages. All Arabic needs a native reader.

Verified Blue Oak 1.0.0 and Zlib commercial permissions. Include THIRD_PARTY.md with every copy. Retain source notices, identify changes and preserve attribution. Unmodified pako 1.0.11 via JSZip 3.10.1 (MIT).

PptxGenJS 4.0.1 and docx 9.22.0 (MIT), Playwright 1.66.1 (Apache-2.0), Noto Sans 6.0.1 and Noto Sans Arabic 6.0.0 (Fontsource, OFL). The identical Office trees at anthropics/skills 719bc4d770751e89b8937629f83a2f87bcdef070 (Apache-2.0) are included once for tests. Source lines by wc include 23,296 unchanged, 0 adapted and 487 new TypeScript including shared service/tests. No independent upstream tests in the copied trees. Full upstream npm development suites untested.

**Tests.** Linux Node 24.22.3, system Chromium 156.0.8078.79. Prior run gave 8/9. The shared harness expected done and got failed on its first normal job under load with a 500 ms deadline. Its unchanged isolated rerun passed. The clean serial rerun passed 9 of 9 with no skips or test changes. Clean correction suite passed 13/13. Default sandbox on. Isolated tests used TEST_DISABLE_SANDBOX=1 after SUID helper failure. Six examples passed native Office schemas and sentence checks against XML and PDF (PDF whitespace and bidi controls normalized). Also exercised table, list, PNG, two slides, overflow, authentication, conflict, replay, size, timeout, stop while waiting and restart. Windows, JPEG rendering and Office visual fidelity untested. Browser fit is measured but native editors may reflow. One page per letter. Host must supervise the process tree on forced termination.

**Run.** Use npm ci --workspaces=false then npm start or npm test with prerequisites in README.md. Set CHROMIUM_PATH, private OUTPUT_DIR, CONTROL_URL and SERVICE_TOKEN. POST /v1/documents with both headers per openapi.json. Verify hashes before use.

Measured 593 seconds plus 3 minutes for corrections. Sample service RSS 134 MB idle and 159 MB peak, 717 MB aggregate peak summing descendants including shared pages. Estimated 16 development hours saved by reusing OOXML writers and validators instead of implementing packaging, relationships and schema checks. Excludes integration.

Branch tip 2ffce5a3e9ab0eacd5454d7c28cffabc353d372f
