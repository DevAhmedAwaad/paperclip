"""Measure extraction offline, one process per engine. Run on Linux."""
import json, re, resource, subprocess, sys, time, unicodedata
from pathlib import Path
from collections import Counter

def extract(engine, path):
    if engine == 'docling':
        from docling.datamodel.document import InputDocument
        from docling.datamodel.base_models import InputFormat
        from docling.backend.docling_parse_backend import ThreadedDoclingParseDocumentBackend
        doc = InputDocument(path_or_stream=path,format=InputFormat.PDF,backend=ThreadedDoclingParseDocumentBackend)
        assert doc.valid, doc.errors
        try:
            return ['\n'.join(c.text for c in page.get_text_cells()) for page in doc._backend.iter_pages()]
        finally:
            doc._backend.unload()
    from pypdf import PdfReader
    return [page.extract_text() for page in PdfReader(path).pages]

def score(a,b):
    # Edit distance on normalized non-whitespace characters.
    a,b = [unicodedata.normalize('NFKC',s) for s in (a,b)]
    nums = lambda s: Counter(re.findall(r'\d+(?:[.٫]\d+)?',s))
    x,y = nums(a),nums(b)
    a,b = [''.join(s.split()) for s in (a,b)]
    row = list(range(len(b)+1))
    for i,c in enumerate(a):
        nxt=[i+1]
        for j,d in enumerate(b):
            nxt.append(min(nxt[-1]+1,row[j+1]+1,row[j]+(c!=d)))
        row=nxt
    return [max(0,len(a)-row[-1]),len(a),sum((x&y).values()),sum(x.values()),int(a==b)]

root = Path('fixtures')
truth = json.loads((root/'truth.json').read_text(encoding='utf8'))
files = [str(root/k) for k in truth]

if len(sys.argv)>1:
    for f in files:
        print(json.dumps(extract(sys.argv[1],Path(f))))
else:
    for engine in ['pdfpig','docling','pypdf','corrected']:
        cmd = [sys.executable,__file__,engine]
        if engine in ['pdfpig','corrected']:
            cmd = ['dotnet','bin/Debug/net10.0/Benchmark.dll',engine,*files]
        start = time.monotonic()
        proc = subprocess.Popen(cmd,stdout=subprocess.PIPE,text=True)
        lines = list(proc.stdout)
        _,status,usage = __import__('os').wait4(proc.pid,0)
        proc.returncode = __import__('os').waitstatus_to_exitcode(status)
        if status: raise RuntimeError(engine)
        elapsed = round(time.monotonic()-start,3)
        rows = {}
        for key,line in zip(truth,lines,strict=True):
            [text]=json.loads(line)
            rows[key] = score(truth[key],text)
        totals = list(map(sum, zip(*rows.values())))
        print(engine,totals,elapsed,usage.ru_maxrss,flush=True)
        Path(engine+'.json').write_text(json.dumps(dict(scores=rows,seconds=elapsed,peakKiB=usage.ru_maxrss),indent=2))
