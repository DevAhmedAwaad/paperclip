# Arabic and mixed PDF text

All Arabic text, including fixture content, needs a native reader. Use Node 24 and .NET SDK 10.0.405. In this directory, set DOTNET_CLI_TELEMETRY_OPTOUT=1 before restoring.

```
npm ci --workspaces=false
dotnet restore --locked-mode
npm test
npm start
```

Pass a local PDF with `npm start -- sample.pdf`. For direct use reference Library/ArabicPdf.csproj and call `ArabicPdf.Extractor.Extract(stream)`. Supply a readable, seekable stream. Handle PdfPig parse errors and impose application resource limits. Coordinates are PDF points from the lower left. No HTTP service or persistent worker. Use the warnings to require human review before extracting facts.

The reader uses PdfPig word geometry and groups baselines within 1.5 points. Each row containing Arabic letters is returned right to left. Inside entirely Arabic words, glyphs are ordered by decreasing x, preserving characters in each glyph before compatibility normalization. Numbers and other mixed tokens retain PdfPig word content. A column layout and a table can have identical geometry. The reader returns spatial rows and flags ordering for review. No OCR. Empty text layers are flagged.

## Reproducing the comparison

Linux only. After npm test, use Python 3.12 with the benchmark-only wheels pinned in requirements.txt (`python -m pip install --only-binary=:all: -r requirements.txt`). Run `python compare.py` offline with the checked-in fixtures. The optional `python fixtures.py` regenerates them with installed fonts, fontconfig and XeTeX 0.999996 on TeX Live 2025/dev. The ReportLab cases deliberately encode unjoined Arabic in reverse display order. They test glyph ordering, not typesetting quality.

Each scores array in the four JSON reports holds correct characters, reference characters, preserved and reference number counts, and an exact reading order indicator. Character score subtracts edit distance from reference length with a floor of zero. Comparison normalizes NFKC and removes whitespace. Number tests separately compare whole decimal tokens including duplicates before removing whitespace. Order requires an exact normalized sequence. Time includes startup and peak RSS is in KiB, each measured in one separate process. The Docling comparison uses its 2.159.2 PDF backend with no downloaded models. Model discovery returned HTTP 403 from huggingface.co/api/models/docling-project/docling-models. No scan result was available. The Python dependencies are benchmark tooling only and must stay out of distributed builds.
