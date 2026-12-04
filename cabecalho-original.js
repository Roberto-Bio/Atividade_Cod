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
 return '<w:p xmlns:w="'+W+'"><w:pPr><w:jc w:val="right"/><w:spacing w:before="0" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="106F88"/><w:sz w:val="20"/></w:rPr><w:t>MODELO '+esc(id)+'</w:t></w:r></w:p>';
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
 return blocks.map(b=>b.parts.join(''));
}
function questionTable(blocks,wide=10100){
 const gap=280, col=Math.floor((wide-gap)/2);
 const cell=(block)=>'<w:tc><w:tcPr><w:tcW w:w="'+col+'" w:type="dxa"/><w:tcMar><w:right w:w="90" w:type="dxa"/><w:left w:w="90" w:type="dxa"/></w:tcMar></w:tcPr>'+(block||'<w:p xmlns:w="'+W+'"/>')+'</w:tc>';
 const trs=[];
 for(let i=0;i<blocks.length;i+=2)trs.push('<w:tr>'+cell(blocks[i])+cell(blocks[i+1])+'</w:tr>');
 return '<w:tbl xmlns:w="'+W+'"><w:tblPr><w:tblW w:w="'+wide+'" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="'+col+'"/><w:gridCol w:w="'+col+'"/></w:tblGrid>'+trs.join('')+'</w:tbl>';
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
export async function preserveOriginalDocxHeader(originalFile,generatedBlob,modelId){
 check(window.JSZip,'Biblioteca Word/ZIP indisponível.');
 const source=await JSZip.loadAsync(await originalFile.arrayBuffer());
 const generated=await JSZip.loadAsync(await generatedBlob.arrayBuffer());
 check(source.file('word/document.xml')&&generated.file('word/document.xml'),'Um dos arquivos Word está inválido.');
 const originalXml=await source.file('word/document.xml').async('string');
 const generatedXml=await generated.file('word/document.xml').async('string');
 const {header,section}=getSourceHeader(originalXml);
 let questions=generatedBlocks(generatedXml);
 questions=await transferFigures(source,generated,questions,modelId);
 const body=header+modelParagraph(modelId)+questionTable(questions,getTableWidth(section))+sectionOneColumn(section);
 source.file('word/document.xml',replaceBody(originalXml,body));
 // Preserve header/footer files, embedded school-logo images, styles, headers and relationships from the uploaded DOCX.
 return source.generateAsync({type:'blob',compression:'DEFLATE'});
}
