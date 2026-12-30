import {imageSize} from 'image-size'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType } from 'docx'
import Pptx from 'pptxgenjs'
import JSZip from 'jszip'
import { Fail } from './service.ts'

type Block = {type:string, content:string | string[] | string[][], factIds:string[]}
type Job = {language:string,kind:string,formats:string[],brand:{name:string,colors:string[],logo?:string},blocks:Block[]}

function requireInput(valid:unknown, id:string|number='request') {
  if (!valid) throw new Fail('INVALID Check '+id+' against the input specification.')
}
const line = (v:unknown) => typeof v==='string' && v.trim() && v.length<=2048 &&
  v.isWellFormed() && !/[\x00-\x1f\ufffe\uffff]/.test(v)
function image(v:unknown){
  if(typeof v!=='string'||v.length>=1400000||!/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(v))return false
  try {
    const bytes=Buffer.from(v.split(',')[1],'base64')
    const {type,width,height}=imageSize(bytes)
    if(type===(v.startsWith('data:image/png;')?'png':'jpg') && width && height && width*height<=8000000)return true
  } catch {}
  throw new Fail('IMAGE Supply a decodable image under 8 megapixels.')
}
const array = (v:any, max:number, check:Function) =>
  Array.isArray(v) && v.length>0 && v.length<=max && v.every(x=>check(x))

function validate({language,kind,formats,brand,blocks}:Job) {
  requireInput(['en','ar'].includes(language) && ['presentation','one_page','offer_letter'].includes(kind))
  const office = kind==='presentation'?'pptx':'docx'
  requireInput(array(formats,2,f=>f==='pdf'||f===office) && new Set(formats).size===formats.length)
  requireInput(line(brand?.name) && brand.name.length<=60 && (brand.logo===undefined || image(brand.logo))
    && array(brand.colors,4,c=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c)), 'brand')
  requireInput(Array.isArray(blocks) && blocks.length>0 && blocks.length<=24)
  blocks.forEach((b,i)=>{
    requireInput(b && Array.isArray(b.factIds) && b.factIds.length<=50 && b.factIds.every(line),'block '+i)
    const c=b.content
    requireInput(b.type==='image'?image(c):b.type==='list'?array(c,10,line):
      b.type==='table'?array(c,10,r=>array(r,5,line) && r.length===c[0].length):
      ['title','text','quote','call_to_action'].includes(b.type) && line(c),'block '+i)
  })
}

const faces = ['','-arabic'].flatMap(s=>[400,700].map(w=>{
  const family='noto-sans'+s
  const font=readFileSync('node_modules/@fontsource/'+family+'/files/'+family+'-'+(s?'arabic':'latin')+'-'+w+'-normal.woff2')
  return '@font-face{font-family:'+(s?'Arabic':'Latin')+';font-weight:'+w+';src:url(data:font/woff2;base64,'+font.toString('base64')+')}'
})).join('')

export async function render(job:Job,dir:string,check:()=>Promise<void>,signal:AbortSignal) {
  validate(job)
  const {kind,brand,language,formats,blocks}=job
  const wide=kind==='presentation', rtl=language==='ar'
  const width=wide?1280:794, height=wide?720:1123
  await check()
  const browser=await chromium.launch({chromiumSandbox:process.env.TEST_DISABLE_SANDBOX!=='1',args:['--host-resolver-rules=MAP * ~NOTFOUND'],executablePath:process.env.CHROMIUM_PATH})
  const close=()=>browser.close().catch(()=>{})
  signal.addEventListener('abort',close,{once:true})
  try {
    await check()
    const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block'})
    await page.route('**/*',r=>r.abort())
    await page.setContent(`<!doctype html><html lang="${language}" dir="${rtl?'rtl':'ltr'}">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
      <style>${faces}
      @page {size:${width}px ${height}px;margin:0}
      *{box-sizing:border-box;margin:0}
      body{font:${wide?26:18}px/1.65 Latin,Arabic,sans-serif;color:#142d40}
      section{height:${height}px;padding:44px 64px;border-top:12px solid ${brand.colors[0]};break-after:page}
      header{display:flex;align-items:center;gap:12px;font-weight:bold;border-bottom:2px solid ${brand.colors.at(-1)};padding-bottom:14px}
      article{margin-top:20px;white-space:pre-wrap}
      .title{font-weight:bold;font-size:${wide?48:34}px;line-height:1.6}
      .quote{border-inline-start:5px solid ${brand.colors[0]};padding-inline-start:20px}
      .call_to_action{background:#142d40;color:white;font-weight:bold;padding:12px 18px}
      .table div{display:flex}
      .table span{flex:1 1 0;min-width:0;padding:8px;border-bottom:1px solid #a9bcca}
      .table div:first-child{background:#e4f0f3;font-weight:bold}
      </style><body></body></html>`)
    const result=await page.evaluate(async ({brand,blocks,wide,height})=>{
      function element(parent:HTMLElement,tag:string,text=''){
        const el=document.createElement(tag)
        el.textContent=text
        parent.append(el)
        return el
      }
      async function raster(parent:HTMLElement,url:string,max:number){
        const source=new Image()
        source.src=url
        await source.decode()
        if(source.width*source.height>8000000)throw Error()
        const canvas=document.createElement('canvas')
        const scale=Math.min(1,max*2/Math.max(source.width,source.height))
        canvas.width=Math.ceil(source.width*scale)
        canvas.height=Math.ceil(source.height*scale)
        canvas.getContext('2d')!.drawImage(source,0,0,canvas.width,canvas.height)
        const img=new Image()
        img.src=canvas.toDataURL('image/png')
        img.width=Math.ceil(canvas.width/2)
        img.height=Math.ceil(canvas.height/2)
        parent.append(img)
        await img.decode()
        return {data:img.src,w:img.width,h:img.height}
      }
      let section:HTMLElement, count=0, logo
      const items=[]
      for (const [i,b] of blocks.entries()){
        if(i===0 || (wide && b.type==='title')){
          section=element(document.body,'section')
          count++
          const head=element(section,'header',brand.name)
          if(brand.logo)logo=await raster(head,brand.logo,45)
          await document.fonts.ready
          if(head.scrollWidth>head.clientWidth)return {error:'brand'}
        }
        const el=element(section!,'article')
        el.className=b.type
        let img
        if(b.type==='image')img=await raster(el,b.content as string,200)
        else if(b.type==='table')for(const row of b.content as string[][]){
          const tr=element(el,'div')
          for(const c of row)element(tr,'span',c)
        }
        else if(b.type==='list')for(const s of b.content as string[])element(el,'div','• '+s)
        else el.textContent=b.content as string
        await document.fonts.ready
        const rect=el.getBoundingClientRect()
        const y=rect.top-section!.getBoundingClientRect().top
        if(y+rect.height>height-100 || [el,...el.querySelectorAll('*')].some(x=>x.scrollWidth>x.clientWidth+1))
          return {error:'block '+i}
        items.push({i,page:count,y,h:rect.height,img})
      }
      return {items,logo}
    },{brand,blocks,wide,height}).catch(()=>{throw new Fail('IMAGE Supply a decodable image under 8 megapixels.')})
    if(result.error)throw new Fail('OVERFLOW Text does not fit in '+result.error+'.')
    const {items,logo}=result
    await check()
    if(formats.includes('pdf'))await page.pdf({path:join(dir,'document.pdf'),printBackground:true,preferCSSPageSize:true})
    const accent=brand.colors[0].slice(1).toUpperCase()
    if(formats.includes('pptx')){
      const ppt=new Pptx()
      ppt.layout='LAYOUT_WIDE'
      let slide
      for (const {i,page,y,h,img} of items!){
        const base={rtlMode:rtl,align:rtl?'right':'left',fontFace:rtl?'Noto Sans Arabic':'Noto Sans',color:'142D40',margin:0} as const
        if(!i || page!==items![i-1].page){
          slide=ppt.addSlide()
          slide.addShape(ppt.ShapeType.rect,{x:0,y:0,w:width/96,h:.125,fill:{color:brand.colors[0].slice(1)},line:{transparency:100}})
          slide.addText(brand.name,{...base,x:logo?1.25:64/96,y:.45,w:logo?10.83:(width-128)/96,h:.6,fontSize:18,bold:true})
          if(logo) slide.addImage({...logo,x:rtl?12:.65,y:.5,w:logo.w/96,h:logo.h/96})
        }
        const {type,content}=blocks[i]
        const pos={x:64/96,y:y/96,w:(width-128)/96,h:h/96}
        if(img)slide!.addImage({...img,x:(rtl?width-64-img.w:64)/96,y:y/96,w:img.w/96,h:img.h/96})
        else if(type==='table')slide!.addTable((content as string[][]).map((r,index)=>
          (rtl?[...r].reverse():r).map(text=>({text,options:index?{}:{fill:{color:'E4F0F3'},bold:true}}))),
          {...base,...pos,fontSize:17,autoPage:false,border:{pt:.5,color:'A9BCCA'}})
        else {
          const quote=type==='quote',cta=type==='call_to_action'
          if(quote)slide!.addShape(ppt.ShapeType.rect,{
            ...pos,x:rtl?pos.x+pos.w-5/96:pos.x,w:5/96,fill:{color:accent},line:{transparency:100}})
          slide!.addText(Array.isArray(content)?content.map(x=>'• '+x).join('\n'):content,
          {...base,...pos,fontSize:type==='title'?32:18,bold:type==='title'||cta,
            ...(cta?{fill:{color:'142D40'},color:'FFFFFF',margin:[12,12,0,0]}:{}),
            ...(quote?{margin:rtl?[0,18,0,0]:[18,0,0,0]}:{})})
        }
      }
      await office(await ppt.write({outputType:'nodebuffer'}) as Buffer,join(dir,'document.pptx'))
    }
    if(formats.includes('docx')){
      const picture=(img:any)=>new ImageRun({type:'png',data:Buffer.from(img.data.split(',')[1],'base64'),transformation:{width:img.w,height:img.h}})
      function paragraph(text:string,type='',img?:any){
        const size=type==='title'?44:25,bold=['title','brand','call_to_action','heading'].includes(type)
        const cta=type==='call_to_action',quote=type==='quote'
        const edge={style:'single' as const,size:26,space:10,color:accent}
        return new Paragraph({bidirectional:rtl,spacing:{after:190,...(cta?{before:150,line:520}:{})},
          ...(cta?{shading:{type:'clear' as const,fill:'142D40'},alignment:'center' as const}:{}),
          ...(quote?{border:rtl?{right:edge}:{left:edge}}:{}),
          ...(type==='brand'?{border:{bottom:edge}}:{}),children:[
          new TextRun({text,bold,boldComplexScript:bold,color:cta?'FFFFFF':type==='brand'?accent:'142D40',size,sizeComplexScript:size,
            font:{ascii:'Noto Sans',hAnsi:'Noto Sans',cs:'Noto Sans Arabic'},rightToLeft:rtl}),
          ...(img?[picture(img)]:[])]})
      }
      const children:(Paragraph|Table)[]=[paragraph(brand.name,'brand',logo)]
      for(const {i,img} of items!){
        const {content,type}=blocks[i]
        if(type==='table')children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},
          rows:(content as string[][]).map((row,index)=>new TableRow({children:(rtl?[...row].reverse():row).map(c=>
            new TableCell({...(index?{}:{shading:{fill:'E4F0F3',type:'clear' as const}}),children:[paragraph(c,index?'':'heading')]}))}))}))
        else if(type==='list')for(const s of content)children.push(paragraph('• '+s))
        else children.push(paragraph(img?'':content as string,type,img))
      }
      const margin={left:960,right:960,top:840,bottom:840}
      await office(await Packer.toBuffer(new Document({sections:[{properties:{page:{margin}},children}]})),join(dir,'document.docx'))
    }
    await check()
    await writeFile(join(dir,'manifest.json'),JSON.stringify(items!.map(({i,page})=>({block:i,page,factIds:blocks[i].factIds}))))
    return rtl?['Arabic needs a native reader.']:[]
  } finally {
    signal.removeEventListener('abort',close)
    await close()
  }
}

// Remove directory-only ZIP entries that can break co-editing.
async function office(buffer:Buffer,path:string){
  const zip=await JSZip.loadAsync(buffer)
  for(const [name,file] of Object.entries(zip.files))if(file.dir)delete zip.files[name]
  await writeFile(path,await zip.generateAsync({type:'nodebuffer'}))
}
