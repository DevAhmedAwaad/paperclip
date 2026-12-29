## Running locally

Use Node 24 and an installed Chromium browser. Set CHROMIUM_PATH to its executable, SERVICE_TOKEN to an independent random secret of at least 32 characters, CONTROL_URL to an HTTP origin on 127.0.0.1 or [::1], and OUTPUT_DIR to a private, persistent directory dedicated to a single running process. Stop the process before restarting with that directory. The service uses its own SQLite file for request replay and crash recovery only. Keep that file with the output. Use PORT to override 8080.

Run `npm ci --workspaces=false`, then `npm start`. Run `npm test` for offline checks using local fixtures. No lifecycle install scripts. GET /health needs no headers. POST the example from openapi.json with Content-Type application/json, Authorization Bearer and X-Run-Token. Use a lowercase UUID and identifiers of 1–96 ASCII letters, digits, underscores or hyphens. One active job per process, 12 MiB input, 120 seconds. Read files only after a done answer from OUTPUT_DIR/requestId. Retry a stopped or interrupted job with a fresh ID only after explicit authorization. The caller owns retention, retry policy and all approvals.

The tests use released npm packages unchanged. No upstream source files were imported separately. The npm tarballs do not include the upstream browser test suites. Those suites were not run. All Arabic needs a native reader.

## Recording contract

Serve en.html and ar.html on a local test server to try the demos. Use only controlled demo sites and invented inputs. An omitted or empty host list permits loopback only. Explicit hostnames replace that list. Allow up to 16 hostnames, 200 HTTP requests per recording and 8 MiB per response. The recorder supports GET, HEAD and POST. Redirects, websockets and service workers are blocked. It does not preserve login sessions or handle complex HTTP headers.

A selector is a single ASCII tag, class or ID. Use up to 32 masks. Keep secrets out of frames, canvas and duplicate elements outside the selected nodes. Use up to 40 steps. Click, type and scroll require a target. Type fills up to 2,000 UTF-16 units. Scroll brings the target into view. zoomTo accepts a factor from 1 through 4. Wait sleeps for ms, from 0 to 5,000. For other actions ms assigns timeline duration with a 300 ms minimum. Default duration is 500 ms. Coordinates use CSS pixels. Times are seconds. Static demos have repeatable pictures. Live content, fonts and changing page scripts can affect pixels.
