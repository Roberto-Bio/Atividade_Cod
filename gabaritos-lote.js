// Gabaritos consolidados na mesma ordem das atividades (2 por A4 horizontal).
import {GABARITO_PAGE,drawGabaritoHalf} from './gabaritos.js?v=6.8.1';
import {payload} from './core.js?v=5.0';
import {qrDataUrl} from './exporters.js?v=5.0';

function verify(ok,message){if(!ok)throw Error(message);}
function image(src){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=src;});}
async function renderPage(project,models,byId,qrCache){
 const page=document.createElement('canvas');page.width=GABARITO_PAGE.width;page.height=GABARITO_PAGE.height;
 const ctx=page.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,page.width,page.height);
 for(let side=0;side<models.length;side++){
  const version=byId.get(models[side]);verify(version,'Modelo do gabarito não encontrado.');
  let qr=qrCache.get(version.id);
  if(!qr){qr=await image(await qrDataUrl(payload(project,version.id)));qrCache.set(version.id,qr);}
  drawGabaritoHalf(ctx,side,project,version,qr);
 }
 return page.toDataURL('image/png');
}
async function wordPages(pngs){
 verify(window.JSZip,'Biblioteca de Word não carregada.');
 const zip=new JSZip(),relationship=[],paragraphs=[];
 // A4 landscape. The embedded image is inset from the edges so Word does not create an extra blank page.
 const w=9350000,h=Math.round(w*GABARITO_PAGE.height/GABARITO_PAGE.width);
 for(let k=0;k<pngs.length;k++){
  const id='rIdGabarito'+(k+1),name='gabarito_'+(k+1)+'.png';
  zip.file('word/media/'+name,pngs[k].split(',')[1],{base64:true});
  relationship.push('<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/'+name+'"/>');
  if(k)paragraphs.push('<w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>');
  paragraphs.push('<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>'+
   '<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">'+
   '<wp:extent cx="'+w+'" cy="'+h+'"/><wp:docPr id="'+(k+1)+'" name="Gabaritos QR lote '+(k+1)+'"/>'+
   '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
   '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="'+(k+1)+'" name="'+name+'"/><pic:cNvPicPr/></pic:nvPicPr>'+
   '<pic:blipFill><a:blip r:embed="'+id+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
   '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'+
   '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>');
 }
 const section='<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="340" w:bottom="340" w:left="340" w:right="340" w:header="0" w:footer="0"/></w:sectPr>';
 zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rOffice" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
 zip.file('word/_rels/document.xml.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+relationship.join('')+'</Relationships>');
 zip.file('word/document.xml','<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+paragraphs.join('')+section+'</w:body></w:document>');
 return zip.generateAsync({type:'blob',compression:'DEFLATE'});
}
export async function consolidatedAnswerKeys(project,versions,order,onProgress=()=>{}){
 verify(window.jspdf?.jsPDF,'Biblioteca PDF não carregada.');
 verify(order.length>0,'A sequência da impressão está vazia.');
 const lookup=new Map(versions.map(x=>[x.id,x]));
 const cache=new Map(),pngs=[];
 const pdf=new jspdf.jsPDF({unit:'mm',format:'a4',orientation:'landscape',compress:true});
 for(let i=0;i<order.length;i+=2){
  const png=await renderPage(project,order.slice(i,i+2),lookup,cache);
  pngs.push(png);
  if(i)pdf.addPage('a4','landscape');
  pdf.addImage(png,'PNG',0,0,297,210,undefined,'FAST');
  onProgress(Math.min(i+2,order.length),order.length);
 }
 return {pdf:pdf.output('blob'),docx:await wordPages(pngs)};
}
