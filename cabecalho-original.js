/**
 * ProvaQR v6.4: cabeçalho do DOCX de origem + questões editáveis em tabela 2 colunas.
 * Sem quebras de seção no meio da página (causa da primeira folha vazia).
 */
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const safe=s=>String(s??'');
const esc=s=>safe(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const check=(b,m)=>{if(!b)throw Error(m);};
const name=n=>(n?.localName||n?.nodeName||'').replace(/^.*:/,'');
const xml=n=>new XMLSerializer().serializeToString(n);
const parse=x=>{const d=new DOMParser().parseFromString(x,'application/xml');check(!d.querySelector('parsererror'),'Documento Word contém XML inválido.');return d;};
function text(n){return [...n.getElementsByTagNameNS(W,'t')].map(t=>t.textContent||'').join('').replace(/\s+/g,' ').trim();}
function isStart(p){return /^(?:(?:QUEST[AÃ]O)\s*)?0?1\s*[.):\-]\s*\S/i.test(text(p));}
function containsFirstQuestion(n){return name(n)==='p'?isStart(n):[...n.getElementsByTagNameNS(W,'p')].some(isStart);}
function isEmptyPara(n){return name(n)==='p'&&!text(n)&&!n.getElementsByTagNameNS(W,'drawing').length&&!n.getElementsByTagNameNS(W,'pict').length;}
function headerPartOfTable(table){
 const copy=table.cloneNode(true),rows=[...copy.childNodes].filter(n=>n.nodeType===1&&name(n)==='tr');
 let hit=false;for(const row of rows){if(hit||containsFirstQuestion(row)){hit=true;row.parentNode.removeChild(row);}}
 return hit&&[...copy.childNodes].some(n=>n.nodeType===1&&name(n)==='tr')?xml(copy):'';
}
function getSourceHeader(original) {
 const root=parse(original);
 const body=root.getElementsByTagNameNS(W,'body')[0];
 check(body,'Não foi encontrado o conteúdo do DOCX original.');
 const nodes=[...body.childNodes].filter(n=>n.nodeType===1),prefix=[];let found=false;
 for(const el of nodes){
  if(name(el)==='sectPr')break;
  if(containsFirstQuestion(el)){
   if(name(el)==='tbl'){
    const p=headerPartOfTable(el);if(p)prefix.push(p);
   }
   found=true;break;
  }
  prefix.push(el);
 }
 check(found,'Questão 01 não localizada. Não é seguro separar o cabeçalho das questões.');
 while(prefix.length&&typeof prefix.at(-1)!=='string'&&isEmptyPara(prefix.at(-1)))prefix.pop();
 // Non-textual school banner images and original tables remain intact and editable where applicable.
 const header=prefix.map(x=>typeof x==='string'?x:xml(x)).join('');
 const section=[...nodes].reverse().find(n=>name(n)==='sectPr');
 const sect=section?xml(section):'<w:sectPr xmlns:w="'+W+'"><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:bottom="800" w:left="900" w:right="900"/></w:sectPr>';
 return {header,section:sect};
}
function sectionOneColumn(section){
 let s=section;
 const one='<w:cols xmlns:w="'+W+'" w:num="1"/>';
 if(/<w:cols\b[^>]*\/>/.test(s))s=s.replace(/<w:cols\b[^>]*\/>/,one);
 else if(/<w:cols\b[^>]*>[\s\S]*?<\/w:cols>/.test(s))s=s.replace(/<w:cols\b[^>]*>[\s\S]*?<\/w:cols>/,one);
 else s=s.replace('</w:sectPr>',one+'</w:sectPr>');
 // Remove section's page-break type if present; only one section at the end.
 s=s.replace(/<w:type\b[^>]*\/>/g,'');
 return s;
}
function modelParagraph(id){
 return '<w:p xmlns:w="'+W+'"><w:pPr><w:jc w:val="right"/><w:spacing w:before="0" w:after="20"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="106F88"/><w:sz w:val="22"/></w:rPr><w:t>MODELO '+esc(id)+'</w:t></w:r></w:p>';
}
// Completa o campo EDUCADOR(A) já existente; não cria uma segunda linha no cabeçalho.
function fillExistingEducator(fragment,teacher){
 const value=String(teacher||'').trim();
 if(!value)return {xml:fragment,found:false};
 const wrapper='<w:root xmlns:w="'+W+'">'+fragment+'</w:root>';
 const doc=parse(wrapper);
 const texts=[...doc.getElementsByTagNameNS(W,'t')];
 const combined=texts.map(n=>n.textContent||'').join('');
 const match=/EDUCADOR\s*\(\s*A\s*\)\s*:?/i.exec(combined);
 if(!match)return {xml:fragment,found:false};
 const end=match.index+match[0].length;
 let cursor=0;
 for(let i=0;i<texts.length;i++){
  const node=texts[i],current=node.textContent||'',next=cursor+current.length;
  if(next>=end){
   const pos=end-cursor;
   const tail=current.slice(pos).replace(/^[\s\u00a0]*_{2,}[\s\u00a0]*/,' ');
   node.textContent=current.slice(0,pos)+(current.slice(0,pos).endsWith(' ')?'':' ')+value+tail;
   node.setAttribute('xml:space','preserve');
   // Elimina somente sublinhados de preenchimento no próximo trecho adjacente.
   for(let j=i+1;j<texts.length;j++){
    const v=texts[j].textContent||'';
    if(!/^[\s\u00a0_]*$/.test(v))break;
    texts[j].textContent=v.replace(/_{2,}/g,'');
   }
   const root=doc.documentElement,serializer=new XMLSerializer();
   return {xml:[...root.childNodes].map(n=>serializer.serializeToString(n)).join(''),found:true};
  }
  cursor=next;
 }
 return {xml:fragment,found:false};
}
function generatedBlocks(generated){
 const doc=parse(generated),body=doc.getElementsByTagNameNS(W,'body')[0];
 check(body,'As questões geradas não contêm um corpo válido.');
 const paragraphs=[...body.childNodes].filter(n=>n.nodeType===1&&name(n)!=='sectPr');
 const blocks=[];let current=null;
 for(const para of paragraphs){
  const m=text(para).match(/^0*(\d{1,3})\s*[.):]\s+\S/);
  if(m){current={num:Number(m[1]),parts:[]};blocks.push(current);}
  if(current)current.parts.push(xml(para));
 }
 check(blocks.length,'Não foram encontradas questões editáveis na prova gerada.');
 check(blocks.every((b,i)=>b.num===i+1),'A numeração das questões geradas não está na sequência correta.');
 // Prevent inherited keepNext/keepLines from moving the entire first row to page 2.
 // The two-column table is allowed to flow naturally across the first page.
 return blocks.map(b=>b.parts.join('')
  .replace(/<w:keepNext\b[^>]*\/>/g,'')
  .replace(/<w:keepLines\b[^>]*\/>/g,'')
  .replace(/<w:pageBreakBefore\b[^>]*\/>/g,'')
  .replace(/<w:br\b[^>]*w:type="page"[^>]*\/>/g,'')
 );
}
function questionTable(blocks,wide=10100){
 // Apenas UMA borda central impressa; bordas externas e internas da tabela ficam desativadas.
 const col=Math.floor(wide/2),half=Math.ceil(blocks.length/2);
 const cell=(group,isLeft)=>{
  const side=isLeft?'<w:right w:val="single" w:sz="8" w:color="475569"/>':'<w:right w:val="nil"/>';
  const borders='<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/>'+side+'</w:tcBorders>';
  return '<w:tc><w:tcPr><w:tcW w:w="'+col+'" w:type="dxa"/>'+
   '<w:tcMar><w:top w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/>'+
   '<w:right w:w="110" w:type="dxa"/><w:left w:w="110" w:type="dxa"/></w:tcMar>'+
   borders+'</w:tcPr>'+group.join('')+'</w:tc>';
 };
 const left=blocks.slice(0,half),right=blocks.slice(half);
 const off='<w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/>'+
  '<w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/>';
 return '<w:tbl xmlns:w="'+W+'"><w:tblPr><w:tblStyle w:val="TableNormal"/>'+
  '<w:tblW w:w="'+wide+'" w:type="dxa"/><w:tblLayout w:type="fixed"/>'+
  '<w:tblCellSpacing w:w="0" w:type="dxa"/><w:tblBorders>'+off+'</w:tblBorders></w:tblPr>'+
  '<w:tblGrid><w:gridCol w:w="'+col+'"/><w:gridCol w:w="'+col+'"/></w:tblGrid>'+
  '<w:tr>'+cell(left,true)+cell(right,false)+'</w:tr></w:tbl>';
}
function getTableWidth(section){
 const w=Number(section.match(/w:pgSz\b[^>]*\bw:w="(\d+)"/)?.[1]||11906);
 const mar=section.match(/<w:pgMar\b[^>]*\/>/)?.[0]||'';
 const left=Number(mar.match(/\bw:left="(\d+)"/)?.[1]||900);
 const right=Number(mar.match(/\bw:right="(\d+)"/)?.[1]||900);
 return Math.min(10600,Math.max(8500,w-left-right-120));
}
function replaceBody(doc,html){
 const re=/(<w:body\b[^>]*>)[\s\S]*?(<\/w:body>)/;
 check(re.test(doc),'Não foi possível substituir as questões no Word.');
 return doc.replace(re,(_,start,end)=>start+html+end);
}
async function transferFigures(src,generated,blocks,model){
 let relationships=await src.file('word/_rels/document.xml.rels')?.async('string');
 if(!relationships)relationships='<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
 const genRelationships=await generated.file('word/_rels/document.xml.rels')?.async('string')||'';
 const imageRels=[...genRelationships.matchAll(/<Relationship\b[^>]*Target="media\/([^"]+)"[^>]*\/>/g)];
 const additions=[];let i=0;let body=blocks.join('###TABLE_SPLIT###');
 for(const match of imageRels) {
  const id=match[0].match(/\bId="([^"]+)"/)?.[1],filename=match[1];
  if(!id||!generated.file('word/media/'+filename))continue;
  const newId='rIdPqrV64Img'+(++i),newFilename='provaqr-'+model+'-'+i+'-'+filename;
  src.file('word/media/'+newFilename,await generated.file('word/media/'+filename).async('uint8array'));
  body=body.replaceAll('r:embed="'+id+'"','r:embed="'+newId+'"');
  additions.push('<Relationship Id="'+newId+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/'+newFilename+'"/>');
 }
 check(relationships.includes('</Relationships>'),'Relações internas do DOCX inválidas.');
 src.file('word/_rels/document.xml.rels',relationships.replace('</Relationships>',additions.join('')+'</Relationships>'));
 const types=await src.file('[Content_Types].xml')?.async('string');
 if(types){
  let next=types;
  for(const ext of ['png','jpeg','jpg']){
   if(!new RegExp('Extension="'+ext+'"').test(next))
    next=next.replace('</Types>','<Default Extension="'+ext+'" ContentType="image/'+(ext==='jpg'?'jpeg':ext)+'"/></Types>');
  }
  src.file('[Content_Types].xml',next);
 }
 return body.split('###TABLE_SPLIT###');
}
export async function preserveOriginalDocxHeader(originalFile,generatedBlob,modelId,teacher=''){
 check(window.JSZip,'Biblioteca Word/ZIP indisponível.');
 const source=await JSZip.loadAsync(await originalFile.arrayBuffer());
 const generated=await JSZip.loadAsync(await generatedBlob.arrayBuffer());
 check(source.file('word/document.xml')&&generated.file('word/document.xml'),'Um dos arquivos Word está inválido.');
 const originalXml=await source.file('word/document.xml').async('string');
 const generatedXml=await generated.file('word/document.xml').async('string');
 const {header,section}=getSourceHeader(originalXml);
 let questions=generatedBlocks(generatedXml);
 questions=await transferFigures(source,generated,questions,modelId);
 const filled=fillExistingEducator(header,teacher);
 const body=filled.xml+modelParagraph(modelId)+questionTable(questions,getTableWidth(section))+sectionOneColumn(section);
 source.file('word/document.xml',replaceBody(originalXml,body));
 // O rótulo EDUCADOR(A) também pode estar no cabeçalho nativo (word/header*.xml).
 if(!filled.found && teacher){
  const names=Object.keys(source.files).filter(p=>/^word\/header\d+\.xml$/i.test(p));
  for(const headerPath of names){
   const xmlHeader=await source.file(headerPath).async('string');
   const found=fillExistingEducator(xmlHeader,teacher);
   if(found.found){source.file(headerPath,found.xml);break;}
  }
 }
 // Preserve header/footer files, embedded school-logo images, styles, headers and relationships from the uploaded DOCX.
 return source.generateAsync({type:'blob',compression:'DEFLATE'});
}


/**
 * Quando a atividade original é PDF, captura SOMENTE a faixa do cabeçalho,
 * anterior à questão 01, e a insere como imagem no corpo de um DOCX
 * editável de uma coluna contendo tabela de questões em duas colunas.
 */
async function headerFromPdf(file,teacher=''){
 check(window.pdfjsLib,'A biblioteca de leitura PDF não está disponível.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 const doc=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
 const page=await doc.getPage(1);
 const content=await page.getTextContent();
 const width=page.view[2]-page.view[0],height=page.view[3]-page.view[1];
 let firstY=Infinity;
 for(const item of content.items){
  const t=String(item.str||'').trim();
  if(/^(?:(?:QUEST[AÃ]O)\s*)?0?1\s*[.):\-](?:\s|$)/i.test(t)){
   const y=height-(item.transform?.[5]||0);
   if(y>height*.09 && y<firstY)firstY=y;
  }
 }
 const cut=Math.min(height*.32,Number.isFinite(firstY)?Math.max(height*.12,firstY-12):height*.22);
 const viewport=page.getViewport({scale:2.2});
 const canvas=document.createElement('canvas');
 canvas.width=Math.round(viewport.width);
 canvas.height=Math.max(80,Math.round(cut*2.2));
 const tmp=document.createElement('canvas');tmp.width=Math.round(viewport.width);tmp.height=Math.round(viewport.height);
 await page.render({canvasContext:tmp.getContext('2d'),viewport}).promise;
 canvas.getContext('2d').drawImage(tmp,0,0,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
 // Digitar no campo EDUCADOR(A) existente na imagem do cabeçalho, sem criar nova linha.
 const who=String(teacher||'').trim();
 if(who){
  const item=content.items.find(it=>/EDUCADOR\s*\(\s*A\s*\)\s*:?/i.test(String(it.str||'')));
  if(item){
   const c=canvas.getContext('2d'),scale=2.2;
   const label=String(item.str||''),x=(item.transform[4]+(item.width||label.length*5)+5)*scale;
   const y=(height-item.transform[5])*scale;
   if(y<canvas.height-4){c.fillStyle='#fff';c.fillRect(x,y-24,Math.max(160,canvas.width-x-32),28);c.fillStyle='#171717';c.font='22px Arial';c.fillText(who,x,y-2,canvas.width-x-34);}
  }
 }
 return canvas.toDataURL('image/png');
}
function inlineHeaderXml(rid,ratio,widthEmu=8950000){
 const h=Math.max(600000,Math.round(widthEmu*ratio));
 return '<w:p xmlns:w="'+W+'"><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:drawing>'+
 '<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">'+
 '<wp:extent cx="'+widthEmu+'" cy="'+h+'"/><wp:docPr id="93501" name="Cabeçalho da atividade original"/>'+
 '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
 '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
 '<pic:nvPicPr><pic:cNvPr id="93501" name="cabecalho-original.png"/><pic:cNvPicPr/></pic:nvPicPr>'+
 '<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="'+rid+'"/>'+
 '<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>'+
 '<a:xfrm><a:off x="0" y="0"/><a:ext cx="'+widthEmu+'" cy="'+h+'"/></a:xfrm>'+
 '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'+
 '</wp:inline></w:drawing></w:r></w:p>';
}
export async function preservePdfHeaderAsDocx(originalPdf,generatedBlob,modelId,teacher=''){
 check(window.JSZip,'Biblioteca Word/ZIP indisponível.');
 const picture=await headerFromPdf(originalPdf,teacher);
 const pic=new Image();
 await new Promise((resolve,reject)=>{pic.onload=resolve;pic.onerror=reject;pic.src=picture;});
 const pack=await JSZip.loadAsync(await generatedBlob.arrayBuffer());
 const doc=await pack.file('word/document.xml').async('string');
 const sect=getSourceHeaderFromGenerated(doc);
 let blocks=generatedBlocks(doc);
 // All relationships from the generated Word are retained; question figures remain valid.
 let rels=await pack.file('word/_rels/document.xml.rels')?.async('string')||'';
 check(rels.includes('</Relationships>'),'As relações do Word estão inválidas.');
 const id='rIdPQRSourcePdfHeader';
 rels=rels.replace('</Relationships>',
  '<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/cabecalho-pdf-original.png"/></Relationships>');
 pack.file('word/_rels/document.xml.rels',rels);
 pack.file('word/media/cabecalho-pdf-original.png',picture.split(',')[1],{base64:true});
 const width=8950000, ratio=pic.naturalHeight/pic.naturalWidth;
 // Evita que o cabeçalho genérico da prova reconstruída seja exibido por cima do cabeçalho original do PDF.
 const cleanSection=sectionOneColumn(sect)
  .replace(/<w:headerReference\b[^>]*\/>/g,'')
  .replace(/<w:footerReference\b[^>]*\/>/g,'');
 const body=inlineHeaderXml(id,ratio,width)+modelParagraph(modelId)+questionTable(blocks,getTableWidth(sect))+cleanSection;
 pack.file('word/document.xml',replaceBody(doc,body));
 return pack.generateAsync({type:'blob',compression:'DEFLATE'});
}
function getSourceHeaderFromGenerated(xml){
 const parsed=parse(xml),body=parsed.getElementsByTagNameNS(W,'body')[0];
 const nodes=[...body.childNodes].filter(x=>x.nodeType===1),sect=[...nodes].reverse().find(x=>name(x)==='sectPr');
 return sect?serializerSafe(sect):'<w:sectPr xmlns:w="'+W+'"><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>';
}
function serializerSafe(node){return new XMLSerializer().serializeToString(node);}
