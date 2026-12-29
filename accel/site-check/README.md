## Running locally

Use Node 24 and an installed Chromium browser. Set CHROMIUM_PATH to its executable, SERVICE_TOKEN to an independent random secret of at least 32 characters, CONTROL_URL to an HTTP origin on 127.0.0.1 or [::1], and OUTPUT_DIR to a private, persistent directory dedicated to a single running process. Stop the process before restarting with that directory. The service uses its own SQLite file for request replay and crash recovery only. Keep that file with the output. Use PORT to override 8080.

Run `npm ci --workspaces=false`, then `npm start`. Run `npm test` for offline checks using local fixtures. No lifecycle install scripts. GET /health needs no headers. POST the example from openapi.json with Content-Type application/json, Authorization Bearer and X-Run-Token. Use a lowercase UUID and identifiers of 1–96 ASCII letters, digits, underscores or hyphens. One active job per process, 12 MiB input, 120 seconds. Read files only after a done answer from OUTPUT_DIR/requestId. Retry a stopped or interrupted job with a fresh ID only after explicit authorization. The caller owns retention, retry policy and all approvals.

The tests use released npm packages unchanged. No upstream source files were imported separately. The npm tarballs do not include the upstream browser test suites. Those suites were not run. All Arabic needs a native reader.

## Visitor checks

Use only owned pages. Do not set TEST_LOOPBACK in normal use. Tests set it to 1 for loopback fixtures and unsandboxed test Chromium only. The regular browser requires a working Chromium sandbox. List at most 16 exact ASCII hostnames and 1–10 pages within maxPages. delayMs is 0–5000 between pages. The visitor gate permits 500 requests, 4 MiB per response and 10 seconds per network transfer. It rejects every redirect, including same-site redirects. Robots must return readable rules or 404/410. Each distinct origin gets a fresh policy per job. Browser transports outside the intercepted paths use an unavailable proxy. Do not expose a proxy on loopback port 1.

Report links are the first 50 distinct allowed URLs per page checked with HEAD. An alternate counts when a matching allowed hreflang URL is declared. Actions are visible named links or buttons. Phone images use a narrow viewport. Lighthouse measures paints from a separate navigation through the same gate. Treat all report content as untrusted when displaying it.
