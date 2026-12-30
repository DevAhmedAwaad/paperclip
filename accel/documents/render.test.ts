import {pathToFileURL} from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import JSZip from 'jszip'
import {example} from './demo.ts'
import {render} from './render.ts'

const run=(j:any,d:string)=>render(j,d,async()=>{},new AbortController().signal)
const normalize=(s:string)=>s.normalize('NFKC').replace(/[\p{Cf}\s]/gu,'')
for(const kind of ['one_page','presentation','offer_letter'])for(const lang of ['en','ar']){
  test(kind+' '+lang,async t=>{
    const dir=mkdtempSync(join(tmpdir(),'doc-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const job=example(kind,lang)
    if(kind==='offer_letter')job.blocks.splice(2,2,{type:'quote',content:lang==='ar'?'شكرا.':'Thank you.',factIds:[]})
    await run(job,dir)
    const ext=job.formats[0]
    const file=join(dir,'document.'+ext)
    if(process.env.OFFICE_PREVIEWS==='1'){
      const out=join(dir,'converted')
      execFileSync('soffice',['-env:UserInstallation='+pathToFileURL(join(dir,'profile')).href,'--headless','--convert-to','pdf','--outdir',out,file])
      execFileSync('pdftoppm',['-png','-r','96',join(out,'document.pdf'),'examples/office-'+kind+'-'+lang])
    }
    const xml=await JSZip.loadAsync(readFileSync(file))
    const native=await xml.file(ext==='docx'?'word/document.xml':'ppt/slides/slide1.xml')!.async('string')
    assert.ok(!native.includes('TargetMode="External"'))
    const pdf=join(dir,'document.pdf')
    const result=execFileSync('pdftotext',['-enc','UTF-8',pdf,'-'],{encoding:'utf8'})
    for(const {content} of job.blocks)for(const word of [content].flat(2)){
      assert.ok(native.includes(word),word)
      assert.ok(normalize(result).includes(normalize(word)),word)
    }
    assert.deepEqual(JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8')),job.blocks.map(({factIds},block)=>({block,page:1,factIds})))
    if(process.env.PREVIEWS==='1')execFileSync('pdftoppm',['-png','-r','96',pdf,'examples/'+kind+'-'+lang])
    const output=execFileSync(process.env.PYTHON||'python',['-B','test/office/validate.py',file],{encoding:'utf8'})
    assert.match(output,/All validations PASSED/)
  })
}
test('input bounds, malformed images and overflow',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'doc-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const j=example()
  await assert.rejects(run({...j,blocks:Array(25).fill(j.blocks[0])},dir),/INVALID/)
  await assert.rejects(run({...j,blocks:[{type:'image',content:'https:\/\/example.org',factIds:[]}]},dir),/INVALID/)
  await assert.rejects(run({...j,blocks:[{type:'image',content:'data:image/png;base64,AAAA',factIds:[]}]},dir),/IMAGE/)
  await assert.rejects(run({...j,blocks:[{type:'text',content:'x'.repeat(2000),factIds:[]}]},dir),/OVERFLOW.*block 0/)
})

test('embedded PNG, literal markup and two-slide manifest',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'doc-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const j=example()
  await run({...j,brand:{...j.brand,logo:image},blocks:[j.blocks[0],{type:'image',content:image,factIds:[]},
    {type:'title',content:'<script> & Example',factIds:['test']}]},dir)
  assert.equal(JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'))[2].page,2)
  const xml=await JSZip.loadAsync(readFileSync(join(dir,'document.pptx')))
  assert.match(await xml.file('ppt/slides/slide2.xml')!.async('string'),/&lt;script&gt; &amp;/)
  assert.ok(xml.file(/^ppt\/media\/.*\.png$/).length>0)
  execFileSync(process.env.PYTHON||'python',['-B','test/office/validate.py',join(dir,'document.pptx')])
})

for(const language of ['en','ar'])for(const kind of ['one_page','presentation']){
 test('native styling '+kind+' '+language,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'style-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const job=example(kind,language)
  job.blocks[2]={type:'quote',content:language==='ar'?'شكرا.':'Thank you.',factIds:[]} // needs a native reader
  await run(job,dir)
  const ext=job.formats[0],file=join(dir,'document.'+ext)
  const zip=await JSZip.loadAsync(readFileSync(file))
  const rtl=language==='ar'
  if(ext==='pptx'){
    const x=await zip.file('ppt/slides/slide1.xml')!.async('string')
    const shapes=x.match(/<p:sp>.*?<\/p:sp>/gs)!
    const cta=shapes.find(s=>s.includes(String(job.blocks.at(-1)!.content)))!
    assert.match(cta,/<p:spPr>.*?<a:solidFill><a:srgbClr val="142D40"/s)
    const header=x.match(/<a:tr .*?<\/a:tr>/s)![0]
    assert.match(header,/val="E4F0F3"/);assert.match(header,/ b="1"/)
    const edge=shapes.find(s=>s.includes('cx="47625"'))!
    assert.match(edge,/val="00786B"/)
    const bounds=(s:string)=>s.match(/<a:off x="(\d+)".*?<a:ext cx="(\d+)"/s)!.slice(1).map(Number)
    const brand=shapes.find(s=>s.includes(job.brand.name))!
    const title=shapes.find(s=>s.includes(String(job.blocks[0].content)))!
    assert.deepEqual(bounds(brand),bounds(title))
    const [left,width]=bounds(title)
    assert.equal(bounds(edge)[0],rtl?left+width-47625:left)
  }else{
    const x=await zip.file('word/document.xml')!.async('string')
    const h=x.match(/<w:tr>.*?<\/w:tr>/s)![0]
    assert.match(h,/w:fill="E4F0F3"/);assert.match(h,/<w:b\/>/);assert.match(h,/<w:bCs\/>/)
    assert.match(x,/<w:shd [^>]*w:fill="142D40"/)
    assert.match(x,/<w:bottom [^>]*w:color="00786B"/)
    assert.match(x,new RegExp('<w:'+(rtl?'right':'left')+' [^>]*w:color="00786B"'))
  }
  execFileSync(process.env.PYTHON||'python',['-B','test/office/validate.py',file])
 })
}
