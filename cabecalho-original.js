/**
 * ProvaQR v6.3 — Reaproveita o cabeçalho real do DOCX de origem.
 * Mantém tabelas, logo, desenhos, estilos, cabeçalhos do Word e relacionamentos do documento original.
 * Modifica somente o corpo depois do primeiro enunciado e acrescenta o identificador do modelo.
 */
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const NS='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const RELS='http://schemas.openxmlformats.org/package/2006/relationships';
const safe=s=>String(s??'');
const esc=s=>safe(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const nodeName=x=>(x?.localName||x?.nodeName||'').replace(/^.*:/,'');
const serializer=()=>new XMLSerializer();
function docText(el){
 return [...el.getElementsByTagNameNS(NS,'t')].map(x=>x.textContent||'').join('').trim().replace(/\s+/g,' ');
}
function startsQuestion(s){
 return /^(?:QUEST[AÃ]O\s*)?0?1\s*[.)\-:]\s*\S/i.test(s.replace(/^\s+/,''));
}
function hasStart(el){
 if(nodeName(el)==='p' && startsQuestion(docText(el)))return true;
 return [...el.getElementsByTagNameNS(NS,'p')].some(p=>startsQuestion(docText(p)));
}
function keepTableHead(table) {
 const clone=table.cloneNode(true);
 const rows=[...clone.childNodes].filter(x=>x.nodeType===1 && nodeName(x)==='tr');
 let hit=false;
 for(const row of rows) {
  if(hit || hasStart(row)){hit=true;row.parentNode.removeChild(row);}
 }
 return [...clone.childNodes].some(x=>x.nodeType===1&&nodeName(x)==='tr') ? serializer().serializeToString(clone) : '';
}
function extractOriginalPrefix(xml) {
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 check(!doc.querySelector('parsererror'),'O modelo DOCX contém XML inválido.');
 const body=doc.getElementsByTagNameNS(NS,'body')[0];
 check(body,'Não foi possível ler o corpo do DOCX original.');
 const children=[...body.childNodes].filter(x=>x.nodeType===1);
 const saved=[];let found=false;
 for(const el of children){
  const n=nodeName(el);
  if(n==='sectPr')continue;
  if(hasStart(el)){
   if(n==='tbl'){const prefix=keepTableHead(el);if(prefix)saved.push(prefix);}
   found=true;break;
  }
  saved.push(serializer().serializeToString(el));
 }
 check(found,'Não foi possível localizar o início da questão 01 para preservar o cabeçalho. Confira a numeração do documento.');
 const final=[...children].reverse().find(x=>nodeName(x)==='sectPr');
 const sectXml=final?serializer().serializeToString(final):'<w:sectPr xmlns:w="'+NS+'"><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1100" w:bottom="900" w:left="900" w:right="900"/></w:sectPr>';
 const signature=saved.join('');
 check(signature.length>35 || /<w:headerReference\b/.test(sectXml),
  'O arquivo não contém um cabeçalho isolável anterior à questão 01. Envie o DOCX original com o cabeçalho completo.');
 return {prefix:signature,sectXml};
}
function changeCols(sect,num){
 let s=sect;
 // Avoid inheriting source column settings that could change the header geometry.
 const cols= '<w:cols xmlns:w="'+NS+'" w:num="'+num+'" w:space="300"/>';
 if(/<w:cols\b[^>]*\/>/.test(s))s=s.replace(/<w:cols\b[^>]*\/>/,cols);
 else if(/<w:cols\b[^>]*>[\s\S]*?<\/w:cols>/.test(s))s=s.replace(/<w:cols\b[^>]*>[\s\S]*?<\/w:cols>/,cols);
 else s=s.replace('</w:sectPr>',cols+'</w:sectPr>');
 return s;
}
function removeQuestionDocSection(xml){
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 check(!doc.querySelector('parsererror'),'Erro ao ler conteúdo gerado do Word.');
 const body=doc.getElementsByTagNameNS(NS,'body')[0];
 check(body,'Corpo das novas questões não encontrado.');
 return [...body.childNodes].filter(x=>x.nodeType===1 && nodeName(x)!=='sectPr').map(x=>serializer().serializeToString(x)).join('');
}
function xmlBodyReplace(xml,body){
 const re=/(<w:body\b[^>]*>)[\s\S]*?(<\/w:body>)/;
 check(re.test(xml),'Não foi possível atualizar o corpo do Word.');
 return xml.replace(re,(_,a,b)=>a+body+b);
}
function appendRelationships(existing,arr){
 if(!arr.length)return existing;
 check(existing.includes('</Relationships>'),'Relações do DOCX original estão inválidas.');
 return existing.replace('</Relationships>',arr.join('')+'</Relationships>');
}
function makeModelP(id){
 return '<w:p xmlns:w="'+NS+'"><w:pPr><w:jc w:val="right"/><w:spacing w:before="40" w:after="90"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="0A6075"/><w:sz w:val="22"/></w:rPr><w:t>MODELO '+esc(id)+'</w:t></w:r></w:p>';
}
export async function preserveOriginalDocxHeader(originalFile, generatedBlob, modelId) {
 check(window.JSZip,'Biblioteca ZIP indisponível.');
 const original=await JSZip.loadAsync(await originalFile.arrayBuffer());
 const generated=await JSZip.loadAsync(await generatedBlob.arrayBuffer());
 check(original.file('word/document.xml'),'Arquivo original não é um Word DOCX válido.');
 const originalXml=await original.file('word/document.xml').async('string');
 const genXml=await generated.file('word/document.xml').async('string');
 const {prefix,sectXml}=extractOriginalPrefix(originalXml);
 let questions=removeQuestionDocSection(genXml);
 const genRels=await generated.file('word/_rels/document.xml.rels')?.async('string')||'';
 let rels=await original.file('word/_rels/document.xml.rels')?.async('string');
 if(!rels)rels='<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="'+RELS+'"></Relationships>';
 const matches=[...genRels.matchAll(/<Relationship\b[^>]*Target="media\/([^"]+)"[^>]*\/>/g)];
 const additions=[];
 let idx=0;
 for(const m of matches) {
  const rel=m[0],oldId=rel.match(/\bId="([^"]+)"/)?.[1],name=m[1];
  if(!oldId)continue;
  const src=generated.file('word/media/'+name);
  if(!src)continue;
  const newId='rIdPQRFigure'+(++idx),newName='pqr-'+modelId+'-'+idx+'-'+name;
  original.file('word/media/'+newName,await src.async('uint8array'));
  questions=questions.replaceAll('r:embed="'+oldId+'"','r:embed="'+newId+'"');
  additions.push('<Relationship Id="'+newId+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/'+newName+'"/>');
 }
 original.file('word/_rels/document.xml.rels',appendRelationships(rels,additions));
 const ct=await original.file('[Content_Types].xml')?.async('string')||'';
 if(ct && ct.includes('</Types>')) {
  let next=ct;
  for(const ext of ['png','jpeg','jpg']){
   if(!new RegExp('Extension="'+ext+'"').test(next))
    next=next.replace('</Types>','<Default Extension="'+ext+'" ContentType="image/'+(ext==='jpg'?'jpeg':ext)+'"/></Types>');
  }
  original.file('[Content_Types].xml',next);
 }
 // Section 1: full-width, from the uploaded Word, retaining its logo, school header and fields.
 // Section 2: new questions in TWO editable text columns.
 // Continuous break keeps the two sections on the same page wherever possible.
 const firstSect=changeCols(sectXml,1).replace('<w:sectPr','<w:sectPr').replace(/(<w:sectPr\b[^>]*>)/,
  '$1<w:type xmlns:w="'+NS+'" w:val="continuous"/>');
 const lastSect=changeCols(sectXml,2);
 const breakP='<w:p xmlns:w="'+NS+'"><w:pPr>'+firstSect+'</w:pPr></w:p>';
 const body=prefix+makeModelP(modelId)+breakP+questions+lastSect;
 original.file('word/document.xml',xmlBodyReplace(originalXml,body));
 return original.generateAsync({type:'blob',compression:'DEFLATE'});
}
