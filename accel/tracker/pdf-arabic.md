# Arabic PDF extraction • tested isolated component

Branch `codex/accel-pdf-arabic`, tested source `309291c3e062e9b1a40fe2017a3c7a9e5aabddd4`. The .NET 10 library adds spatial reading order to PdfPig. All Arabic needs a native reader.

| Linux benchmark, 21 PDFs from three programs | Characters /570 | Numbers /42 | Exact order /21 | Seconds | Peak KiB |
|---|---:|---:|---:|---:|---:|
| PdfPig 0.1.16 Apache-2.0 |249|12|3|1.648|91208|
| Docling 2.159.2 MIT, PDF backend |468|42|14|8.751|133144|
| pypdf 6.21.4 BSD-3-Clause |444|23|8|0.884|29356|
| Corrected PdfPig |537|42|18|2.606|91696|

The selected library keeps every number and matches or improves all three English controls. Three two-column pages require manual ordering and return warnings. Scans untested, model discovery failed with HTTP 403. No scan inference or remote calls. Characters use normalized edit distance, see README.md. Standalone tests 22 PDFs passed in a clean checkout, zero assertion failures. Idle/peak process RSS 27.5 MB and 98.3 MB. Windows untested. No service auth, jobs, restart or stop semantics. No adapted or copied upstream files or corresponding upstream file tests. 297 new code lines plus fixtures, reports and metadata.

From the part directory run `npm ci --workspaces=false`, `dotnet restore --locked-mode`, then `npm test` or `npm start`. Reference Library/ArabicPdf.csproj and call `ArabicPdf.Extractor.Extract(stream)`. Enforce file limits externally and review warnings before using the text.

Measured 10 minutes elapsed including setup, overlapping another part. Estimated 6–10 development hours saved by reusing parsing and word segmentation. Claude can begin integration: yes.

Branch tip 0fde7df93df7dcc01cc5e7757e5fd79159748d33
