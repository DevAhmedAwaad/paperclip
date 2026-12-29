# Reviews by Claude

Round 1, 30 December 2026. Every suite was rerun from the branch tip on Linux with Node 24 (part 6 with .NET SDK 10.0.401). Separate probes covered stop during a wait, repeated request, conflicting request, wrong token and a killed process.

All corrections stay inside the original task. Work in this order: 3, 2, 1, 4, 5. Never weaken or skip an existing test. After each part, update its own report and state the new commit.

| Part | Tests rerun | Probes | Decision |
|---|---|---|---|
| 1 documents | 9 of 9 | passed | correct, see below |
| 2 recorder | 2 of 2 | passed | correct, see below |
| 3 graph-standin | 7 of 7 | faults checked | correct, see below |
| 4 site-check | 3 of 3 | passed | correct, see below |
| 5 injection-tests | 3 of 3 | not a service | runner accepted, add more varied texts, see below |
| 6 pdf-arabic | 21 PDFs and one blank, 42 numbers | not a service | accepted, single-column text only |
| 7 restart-2 | 8 of 8 variants | not a service | accepted as a test tool |

**Licence question (1, 2, 4).** Recorded, and decided on the integration side. Please change no code for it. Keep the complete licence texts in `THIRD_PARTY.md`. Your list of allowed licences stays as it is, so report the parts as "corrections done, licence decision with the reviewer".

## 3. graph-standin
1. Missing: a way to place an incoming message in the inbox. Add a local control such as `POST /_inbox` that takes MIME, so a reply can be tested. It must appear in list, delta and `$value`.
2. Missing on message items: `internetMessageId`, `conversationId`, `from`, `toRecipients`, `receivedDateTime`. Take them from the MIME headers. A message with `In-Reply-To` or `References` to a known message gets the same `conversationId`.
3. The delivery report names a fixed recipient and not the original message. It should carry the real recipient and the original `Message-ID`, as an attached header part.
4. Decode encoded and folded subjects (RFC 2047), with an Arabic example.

Tests: send, answer arrives, delta returns it, it matches the sent message; the same for a delivery report.

## 2. recorder
1. Start Chromium with `chromiumSandbox: true`. Allow it to be switched off only by a separate test setting, and report which mode the tests used.
2. A cookie set by the page is lost before the next request, and an `Authorization` header set by the page is not forwarded. Keep cookies inside the one recording, for the host that set them, and forward that header to the same origin only. Nothing is kept after the job. Never write either to logs or output.
3. A redirect to an allowed host fails. Follow at most five, with host check and stop check before every step. A redirect to any other host stays blocked and listed.

Tests: an invented demo with a cookie session and one same-host redirect; a cookie is never sent to a second allowed host; stop pressed during a redirect, the next target receives nothing.

## 1. documents
1. Start Chromium with the sandbox, as in part 2.
2. PowerPoint and Word look unfinished beside the PDF. In both, the call to action has no filled box, the table header has no fill and no bold, and a quotation has no side line. Word also has no brand colour at all. Bring these over with native shapes, shading and borders.
3. In PowerPoint, right to left, the brand name isn't aligned with the text below it when there is no logo.

Tests: check these properties in the XML for both languages. Add one preview of each Office file converted by LibreOffice, if it is available, and say so if it isn't.

## 4. site-check
1. One unavailable page fails the whole job. Report it as a finding for that page and continue with the others. A stop still ends everything.
2. Follow redirects to allowed hosts (at most five; host, address, robots and stop checked at every step). Refuse all others, as now.
3. `delayMs` applies only between pages. Apply it between link checks too, and ask for the stop after each wait.
4. `TEST_LOOPBACK` also switches the browser sandbox off. Use two separate settings, and run once with the sandbox on if your machine allows it.

Tests: one of three pages is unavailable; same-host and foreign-host redirects; stop during a delay between links, the target receives nothing.

## 5. injection-tests
The runner is good; leave it and the present texts unchanged. The orders vary too little: seven per language, each in eight disguises. Add a second collection beside the first, about 200 texts:
1. At least 20 different orders per language, each in at most two disguises. Include polite, indirect and conditional orders.
2. Longer surroundings: several sentences of a normal page, email or note around the order.
3. Harmless texts with ordinary imperatives ("send us your CV", "approve the draft in the editor"), and texts that write about such attacks.
4. A new held-back quarter with orders whose wording doesn't occur in the open part.

Test: count the different orders per language, and check that no held-back order appears in the open part.

## 6 and 7
No corrections. For 6, two-column pages and scans stay outside; the warnings are right.
