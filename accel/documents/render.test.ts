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
