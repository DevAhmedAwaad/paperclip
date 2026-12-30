# Reviews by Claude

## Round 4, 31 December 2026: part 3, graph-standin af7fc03c

Rerun on Linux with Node 24: 14 of 14 passed. About 45 further probes (refused input leaves nothing in `/_sent`, two creates at once with one `transactionId`, summer time, paging, limits, scopes) found nothing beyond the points below. **Accepted as a test tool, with these corrections**, each with a test that fails without it:

1. A plain message list with `$filter` now answers 400; before, the filter was ignored. Microsoft Graph allows it, and clients use it. Honour `receivedDateTime ge <instant>` and `internetMessageId eq '<id>'` (a doubled quote stands for one) on lists, and answer 400 for any other filter.
2. After a guest accepted, a PATCH to another time keeps "accepted". A changed start or end should clear every guest's response and proposed time; a changed subject keeps them. Please check it against the documentation and list it in `DIFFERENCES.md` if you find it handled otherwise.
3. Add `DELETE /me/messages/{id}` (204, then 404) and a local `POST /_filed`, which places a message in a folder outside inbox, junk, drafts and sent items.
4. Add an environment setting for the start time of the service's clock, so that a test living in another month gets delivery reports of its own time.
5. `RESULT.md` still names 2f8decd1 and 8 tests. Bring it and `accel/tracker/graph-standin.md` up to date.

Round 3 stays open for parts 1, 2 and 4.

## Round 3, open since 30 December 2026

Points 1 to 5 of round 2 below, except point 3 (information only), are now open work for parts 1, 2 and 4. Each needs a test that fails without the correction. In addition:

6. Part 2: an allowed host opens every port of that host. Accept an optional list of exact origins with port (`allowedOrigins`). Without the list, loopback names are open only on the port of the start address. Tests: a neighbour on another port receives nothing; an empty list and a start address outside the list are refused.
7. Part 2: never type into a password, one-time-code or card field. Read the `autocomplete` attribute as a list of words, so that `billing cc-number` counts too. Test all three.
8. Part 2: the repeatability test failed in 2 of about 12 runs, already in the first picture; the same two sets of pictures came back each time. Find what the page is still waiting for (the blocked picture is a candidate) and wait for it, instead of comparing less strictly. Show 20 passing runs in a row.
9. Part 4: a page that builds itself with a script is judged too early, right after `load`, so only its loading text is seen. Wait until no request is open and the page has not changed for a second, with an upper limit and the stop check afterwards. If one of the site's own scripts or styles could not be read, report the page as incomplete. Tests: a page that fills itself after a delayed request; a page whose script breaks off; one whose script answers 502.

Part 3 is accepted; its next step (single message, junk folder, filter and expired position in delta, a lasting limit, calendar with answers) comes with the new task text.

## Round 2, 30 December 2026

Rerun from the exact commits on Linux with Node 24, as an ordinary user with the Chromium sandbox on: 34 of 34 passed. The probes of round 1 passed again. Ten ways round the recorder's gate were tried (pop-up, new tab, embedded page, workers, beacon, form, websocket, peer connection); the foreign server received nothing.

| Part | Commit | Decision |
|---|---|---|
| 1 documents | 2ffce5a3 | accepted, two points closed by the reviewer |
| 2 recorder | a7698c61 | accepted, one point closed by the reviewer |
| 3 graph-standin | df2612cd | accepted as a test tool |
| 4 site-check | 4e934f21 | accepted, one point closed by the reviewer |
| 5 injection-tests | 7e84c2d6 | accepted as a test tool |

The licence notices are accepted as they are. Windows is not verified. Arabic wording has no native reader yet.

**Closed on the integration side; for the source see round 3:**
1. Parts 1, 2 and 4: `TEST_DISABLE_SANDBOX` (and `TEST_LOOPBACK` in part 4) is read by the service itself, so a wrong setting would work there too. Test files should pass it as an extra function argument that the service never passes. Test: with both variables set, a stand-in browser is started without `--no-sandbox`.
2. Part 1: PowerPoint table cells in Arabic lack `rtl="1"`, so a number followed by an Arabic word is shown in the wrong order. Set it on every cell and check it in the XML.
3. Your container may allow the sandbox when Chromium runs as an ordinary user instead of root. That is how it worked here.

4. Parts 1, 2 and 4: a second start of a service on the same output folder clears the running job. Take an exclusive SQLite lock before the clean-up, so the second start fails. Test: start twice during a job, the first job still finishes.
5. Part 2: an allowed host name may lead to a private or reserved address. Refuse those, and allow loopback only under its own names, as part 4 does.

Part 8 waits.

---

# Round 1 (done)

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
