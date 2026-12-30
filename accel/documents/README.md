# Document demonstration

Preserve THIRD_PARTY.md with every copy. Chromium sandboxing defaults on. TEST_DISABLE_SANDBOX=1 is reserved for isolated tests. Every Arabic example needs a native reader.

Install in this directory on Node 24 with `npm ci --workspaces=false`. Install Chromium separately and set CHROMIUM_PATH to its executable, or preinstall Playwright's pinned browser. Use local Noto Sans and Noto Sans Arabic fonts when opening Office files. PDF embeds font subsets.

Set SERVICE_TOKEN to a random secret of at least 32 characters, OUTPUT_DIR to a private directory dedicated to one service instance, CONTROL_URL to an HTTP loopback origin with numeric IP and no trailing slash, and optionally PORT (8080 by default). Run `npm start`. The caller retains the files and request ledger for the required replay period. The caller must supervise the process tree on forced termination.

GET /health returns `{"ok":true}`. POST /v1/documents takes the example in openapi.json with a fresh UUID and two headers, Authorization (Bearer followed by SERVICE_TOKEN) and X-Run-Token (the per-task credential for the control origin). The caller should only read files under OUTPUT_DIR/requestId after a done result and verify the returned hashes. A duplicate with changed content returns 409. A busy worker returns 503. Manifest block indices start at zero and pages at one.

A title starts a slide in presentation mode. Other kinds fit one portrait page. Send strings for prose, arrays of strings for lists, rectangular string matrices for tables and PNG or JPEG data URLs for images or logo. Use separate blocks for separate paragraphs. The 12 MiB total, 120 second deadline, 24 blocks, 2048 UTF-16 units per line, 10 rows, 5 columns and 8 megapixel raster ceilings are independent of the measured page fit. Only the PDF layout is measured. Editors can reflow Office output.

Tests require Python 3.12 with defusedxml 0.7.1 and lxml 6.0.2 installed separately, plus pdftotext on PATH. Set PYTHON to override the Python executable. Run `npm test` offline. PREVIEWS=1 also needs pdftoppm and regenerates the six example pictures from the PDFs. Keep these tools outside the service distribution.

Use OFFICE_PREVIEWS=1 with LibreOffice (soffice) and pdftoppm on PATH to regenerate examples/office-*.png during tests. The other six PNGs are direct PDF previews. All Arabic needs a native reader.
