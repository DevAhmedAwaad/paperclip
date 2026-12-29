"""Create disposable PDFs with known logical reading order. Arabic needs a native reader."""
import json, os, re, subprocess
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from weasyprint import HTML

# Each tuple gives a line of independent cells, right to left except English.
pages = {
    'arabic': [('أهلا بكم في الواحة',), ('نعمل معا من أجل الغد',)],
    'mixed': [('منتجات', 'Stone', '54'), ('التسليم', 'Box', '٢٠٢٦')],
    'table': [('البند','الكمية','السعر'), ('ورق','١٢','٣٤٥'), ('قلم','78','901')],
    'columns': [('شمال','شرق'), ('جنوب','غرب'), ('ربيع','صيف')],
    'header': [('عرض', '١٢٣'), ('خدمات التوصيل',), ('صفحة', '2')],
    'digits': [('السعر','120.50','٤٥٫٧٥'), ('الرقم','٢٤','٦٨')],
    'english': [('Local market',), ('Delivery tomorrow',), ('12','34')],
}
arabic = 'Noto Sans Arabic'
latin = 'Noto Sans'
for font in [arabic, latin]:
    path = subprocess.check_output(['fc-match','-f','%{file}',font],text=True)
    pdfmetrics.registerFont(TTFont(font,path))

dest = Path('fixtures').resolve()
dest.mkdir(exist_ok=True)
truth = {}
for producer in ('reportlab','weasyprint','xelatex'):
    for name,rows in pages.items():
        target = dest / (producer+'-'+name+'.pdf')
        lines = list(zip(*rows)) if name == 'columns' else rows
        truth[target.name] = '\n'.join(' '.join(row) for row in lines)
        rtl = name != 'english'
        if producer == 'weasyprint':
            html = '<style>body{font:18pt "Noto Sans Arabic","Noto Sans"}table{width:100%}td{padding:9px}</style>'
            html += '<table dir="'+('rtl' if rtl else 'ltr')+'">'
            for row in rows:
                html += '<tr>'+''.join('<td>'+s+'</td>' for s in row)+'</tr>'
            HTML(string=html+'</table>').write_pdf(target)
        elif producer == 'reportlab':
            c = Canvas(str(target), invariant=1)
            for y,row in enumerate(rows):
                for x,s in enumerate(row):
                    is_ar = bool(re.search('[ء-ي]',s))
                    # Simulate visually stored glyphs, retaining number order.
                    c.setFont(arabic if not s.isascii() else latin,16)
                    pos = (455 - 160*x) if rtl else (75 + 160*x)
                    draw = c.drawRightString if rtl else c.drawString
                    draw(pos,740-y*45,s[::-1] if is_ar else s)
            c.save()
        else:
            tex = r"""\documentclass{article}
\usepackage{fontspec}
\setmainfont{Noto Sans}
\newfontfamily\arabicfont[Script=Arabic]{Noto Sans Arabic}
\pagestyle{empty}\TeXXeTstate=1
\begin{document}
"""
            for row in rows:
                tex += r'\noindent '
                for s in (reversed(row) if rtl else row):
                    if re.search('[ء-ي]',s):
                        s = r'{\arabicfont\beginR '+s+r'\endR}'
                    elif not s.isascii():
                        s = r'{\arabicfont '+s+'}'
                    tex += r'\makebox['+str(330//len(row))+'pt]{'+s+'}'
                tex += '\\par\n'
            target.with_suffix('.tex').write_text(tex+r'\end{document}',encoding='utf8')
            subprocess.run(['xelatex','-no-shell-escape','-halt-on-error','-interaction=batchmode',
                target.with_suffix('.tex').name],cwd=dest,check=True,stdout=subprocess.DEVNULL)
(dest/'truth.json').write_text(json.dumps(truth,ensure_ascii=False,indent=2),encoding='utf8')
extra = Canvas(str(dest/'blank-pages.pdf'),invariant=1)
extra.showPage()
extra.showPage()
extra.save()
