// ProvaQR v6.7: ordem única, balanceada e sem blocos por modelo
export function balancedPrintOrder(versions,total){
 if(!Number.isInteger(total)||total<1||total>500)throw Error('Quantidade de cópias: 1 a 500.');
 if(!versions?.length)throw Error('Não há modelos de avaliação.');
 const ids=versions.map(v=>v.id),per=Math.floor(total/ids.length),extra=total%ids.length;
 const randomize=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 const extras=new Set(randomize(ids).slice(0,extra));
 const remaining=new Map(ids.map(id=>[id,per+(extras.has(id)?1:0)]));
 const order=[];
 while(order.length<total){
  const last=order.at(-1);
  let candidates=ids.filter(id=>remaining.get(id)>0&&id!==last);
  if(!candidates.length)candidates=ids.filter(id=>remaining.get(id)>0);
  const max=Math.max(...candidates.map(id=>remaining.get(id)));
  const finalists=randomize(candidates.filter(id=>remaining.get(id)===max));
  const id=finalists[0];
  order.push(id);remaining.set(id,remaining.get(id)-1);
 }
 return order;
}
export async function mergePdfCopies(pdfMap,order,cardPdfs=new Map()){
 if(!window.PDFLib?.PDFDocument)throw Error('Biblioteca PDF-Lib não carregada.');
 const merged=await PDFLib.PDFDocument.create(),sources=new Map();
 for(const id of new Set(order))sources.set(id,await PDFLib.PDFDocument.load(await pdfMap.get(id).arrayBuffer()));
 const cards=new Map();
 for(const id of new Set(order)){
  const pdf=cardPdfs.get(id);if(pdf)cards.set(id,await PDFLib.PDFDocument.load(await pdf.arrayBuffer()));
 }
 for(const id of order){
  const src=sources.get(id),pages=await merged.copyPages(src,src.getPageIndices());
  pages.forEach(page=>merged.addPage(page));
  // O cartão óptico do mesmo modelo fica imediatamente após a última página da prova.
  const key=cards.get(id);
  if(key){const sheet=await merged.copyPages(key,key.getPageIndices());sheet.forEach(page=>merged.addPage(page));}
 }
 return new Blob([await merged.save()],{type:'application/pdf'});
}
export async function mergeDocxCopies(docxMap,order,cardPngs=new Map()){
 if(!window.JSZip)throw Error('Biblioteca ZIP não carregada.');
 if(!order.length)throw Error('Nenhuma atividade selecionada.');
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const first=await JSZip.loadAsync(await docxMap.get(order[0]).arrayBuffer());
 const original=await first.file('word/document.xml').async('string');
 const xmlDoc=txt=>new DOMParser().parseFromString(txt,'application/xml');
 const serializer=new XMLSerializer();
 function parts(txt){
  const root=xmlDoc(txt);
  if(root.querySelector('parsererror'))throw Error('XML DOCX inválido.');
  const body=root.getElementsByTagNameNS(W,'body')[0];
  if(!body)throw Error('Documento Word sem corpo.');
  const elems=[...body.childNodes].filter(e=>e.nodeType===1);
  const sect=elems.findLast(e=>e.localName==='sectPr');
  return {content:elems.filter(e=>e.localName!=='sectPr').map(e=>serializer.serializeToString(e)).join(''),
   section:sect?serializer.serializeToString(sect):''};
 }
 const relPath='word/_rels/document.xml.rels',rels=await first.file(relPath).async('string');
 let added='',number=10000;
 const byModel=new Map();
 for(const id of new Set(order)){
  const docx=await JSZip.loadAsync(await docxMap.get(id).arrayBuffer());
  let body=parts(await docx.file('word/document.xml').async('string')).content;
  const rxml=await docx.file(relPath)?.async('string')||'';
  const map=new Map();
  for(const m of rxml.matchAll(/<Relationship\b[^>]*\/>/g)){
   const el=m[0],rid=el.match(/\bId="([^"]+)"/)?.[1],target=el.match(/\bTarget="([^"]+)"/)?.[1],type=el.match(/\bType="([^"]+)"/)?.[1];
   if(rid&&target&&type)map.set(rid,{target,type});
  }
  for(const oldId of new Set([...body.matchAll(/\br:embed="([^"]+)"/g)].map(m=>m[1]))){
   const rel=map.get(oldId);
   if(!rel||!rel.type.endsWith('/image'))continue;
   const imagePath=rel.target.startsWith('/')?rel.target.slice(1):'word/'+rel.target;
   const img=docx.file(imagePath);
   if(!img)throw Error('Figura ausente no Word: '+imagePath);
   const newId='rIdBatch'+(++number),newTarget='media/batch_'+number+'_'+rel.target.split('/').pop();
   first.file('word/'+newTarget,await img.async('uint8array'));
   body=body.replaceAll('r:embed="'+oldId+'"','r:embed="'+newId+'"');
   added+='<Relationship Id="'+newId+'" Type="'+rel.type+'" Target="'+newTarget+'"/>';
  }
  byModel.set(id,body);
 }
 const breaker='<w:p xmlns:w="'+W+'"><w:r><w:br w:type="page"/></w:r></w:p>';
 // O gabarito é uma folha de respostas em branco, com QR e bolinhas do modelo correspondente.
 const cards=new Map();
 for(const [id,png] of cardPngs){
  const uid='rIdCard'+(++number),file='media/ProvaQR_Cartao_'+number+'.png';
  first.file('word/'+file,png,{base64:true});
  added+='<Relationship Id="'+uid+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="'+file+'"/>';
  // Cartão compacto de 128 mm, proporção óptica original (1068 x 702).
  const cx=4608000,cy=Math.round(cx*702/1068);
  const img='<w:p xmlns:w="'+W+'"><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0"/></w:pPr>'+
   '<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">'+
   '<wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+number+'" name="Gabarito QR modelo '+id+'"/>'+
   '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
   '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="'+number+'" name="Gabarito_'+id+'.png"/><pic:cNvPicPr/></pic:nvPicPr>'+
   '<pic:blipFill><a:blip r:embed="'+uid+'" xmlns:r="'+R+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
   '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'+
   '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  cards.set(id,img);
 }
 const originalParts=parts(original);
 const joined=order.map((id,i)=>(i?breaker:'')+byModel.get(id)+(cards.has(id)?cards.get(id):'')).join('')+originalParts.section;
 // Rodapé real do Word: repete-se automaticamente em TODAS as páginas, inclusive na folha QR.
 const copyright='ProvaQR - System developed by José Roberto Amorim - Copyright © 2026.';
 const escapeXml=v=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const footerId='rIdProvaQRFooter';
 const footXml='<?xml version="1.0" encoding="UTF-8"?>'+
  '<w:ftr xmlns:w="'+W+'"><w:p><w:pPr><w:jc w:val="center"/>'+
  '<w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>'+
  '<w:sz w:val="15"/><w:color w:val="666666"/></w:rPr><w:t>'+escapeXml(copyright)+'</w:t></w:r></w:p></w:ftr>';
 first.file('word/footerProvaQR.xml',footXml);
 added+='<Relationship Id="'+footerId+'" Type="'+R+'/footer" Target="footerProvaQR.xml"/>';
 const sectionWithFooter=originalParts.section.replace(/<w:footerReference\b[^>]*\/>/g,'')
  .replace(/(<w:sectPr\b[^>]*>)/,'$1<w:footerReference w:type="default" r:id="'+footerId+'"/>');
 const finalized=order.map((id,i)=>(i?breaker:'')+byModel.get(id)+(cards.has(id)?cards.get(id):'')).join('')+sectionWithFooter;
 const result=original.replace(/(<w:body\b[^>]*>)[\s\S]*?(<\/w:body>)/,(_,start,end)=>start+finalized+end);
 if(result===original)throw Error('Falha ao unir provas no Word.');
 first.file('word/document.xml',result);
 first.file(relPath,rels.replace('</Relationships>',added+'</Relationships>'));
 const ct=await first.file('[Content_Types].xml').async('string');
 let types=ct;for(const [ext,mime] of [['png','image/png'],['jpeg','image/jpeg'],['jpg','image/jpeg']]){
  if(!types.includes('Extension="'+ext+'"'))types=types.replace('</Types>','<Default Extension="'+ext+'" ContentType="'+mime+'"/></Types>');
 }
 if(!types.includes('PartName="/word/footerProvaQR.xml"'))types=types.replace('</Types>','<Override PartName="/word/footerProvaQR.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>');
 first.file('[Content_Types].xml',types);
 return first.generateAsync({type:'blob',compression:'DEFLATE'});
}
