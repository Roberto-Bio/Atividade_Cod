/**
 * ProvaQR v6.4 - Modelo enviado: mantém cada página visualmente idêntica,
 * substituindo só a região reservada ao cartão por QR + bolinhas e marcadores.
 * Os gabaritos DOCX contêm páginas fixas (imagens de alta resolução) para
 * impedir que o Word reposicione as áreas óticas. A ATIVIDADE segue editável.
 */
import {payload,ANSWER_RECT} from './core.js?v=5.0';
import {drawReadableCard} from './gabaritos.js?v=5.0';
import {qrDataUrl} from './exporters.js?v=5.0';
import {renderDocxPages} from './render-documento.js?v=6.4';

const verify=(yes,msg)=>{if(!yes)throw Error(msg);};
function loadImage(url){return new Promise((ok,fail)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=fail;i.src=url;});}
async function qrCard(project,version){
 const qr=await loadImage(await qrDataUrl(payload(project,version.id)));
 const canvas=document.createElement('canvas');
 canvas.width=ANSWER_RECT.w;canvas.height=ANSWER_RECT.h;
 drawReadableCard(canvas.getContext('2d'),project,version,qr);
 return canvas;
}
async function renderPdfOriginal(file){
 verify(window.pdfjsLib,'Leitor de PDF indisponível.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
 const pages=[];
 for(let p=1;p<=pdf.numPages;p++){
  const page=await pdf.getPage(p),viewport=page.getViewport({scale:2.4});
  const canvas=document.createElement('canvas');canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
  await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
  pages.push(canvas);
 }
 return pages;
}
async function pageCanvases(template){
 if(/\.docx$/i.test(template.name))return renderDocxPages(template);
 if(/\.pdf$/i.test(template.name))return renderPdfOriginal(template);
 throw Error('O modelo do gabarito deve ser DOCX ou PDF.');
}
function positions(isLandscape){
 // A4 paisagem: duas vias na mesma página, cada uma com QR da MESMA versão.
 // O modelo original enviado tem as instruções na parte de cima e as bolinhas embaixo.
 // Somente a região das bolinhas é substituída; o cabeçalho e instruções ficam intactos.
 return isLandscape
 ? [{x:23,y:137,w:104,h:68.4},{x:171.5,y:137,w:104,h:68.4}]
 : [{x:28,y:190,w:154,h:101.3}];
}
function combinePage(original,card,model){
 const out=document.createElement('canvas');
 out.width=original.width;out.height=original.height;
 const ctx=out.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(original,0,0);
 const landscape=out.width>out.height;
 const baseW=landscape?297:210,baseH=landscape?210:297;
 const ps=positions(landscape),sx=out.width/baseW,sy=out.height/baseH;
 for(const p of ps){
  const x=Math.round(p.x*sx),y=Math.round(p.y*sy);
  const w=Math.round(p.w*sx),h=Math.round(p.h*sy);
  ctx.fillStyle='#fff';ctx.fillRect(x-2,y-2,w+4,h+4);
  ctx.drawImage(card,x,y,w,h);
 }
 return out;
}
function pdfFromCanvases(pages){
 verify(window.jspdf?.jsPDF,'Biblioteca PDF indisponível.');
 const first=pages[0],landscape=first.width>first.height;
 const d=new jspdf.jsPDF({orientation:landscape?'landscape':'portrait',unit:'mm',format:'a4',compress:true});
 for(let i=0;i<pages.length;i++){
  const c=pages[i],wide=c.width>c.height;
  if(i)d.addPage('a4',wide?'landscape':'portrait');
  d.addImage(c.toDataURL('image/png'),'PNG',0,0,wide?297:210,wide?210:297,undefined,'FAST');
 }
 return d.output('blob');
}
const enc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function docxFromCanvases(pages){
 verify(window.JSZip,'Biblioteca ZIP indisponível.');
 const zip=new JSZip(),rels=[],body=[];
 const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const landscape=pages[0].width>pages[0].height;
 const pgw=landscape?16838:11906,pgh=landscape?11906:16838;
 // Margens mínimas evitam que a imagem de página inteira provoque uma página vazia.
 const twipMargin=180;
 for(let i=0;i<pages.length;i++){
  const id='rIdPQR'+(i+1),image='pagina-'+(i+1)+'.png',cx=(pgw-2*twipMargin)*635,cy=(pgh-2*twipMargin)*635; // 1 twip = 635 EMU
  zip.file('word/media/'+image,pages[i].toDataURL('image/png').split(',')[1],{base64:true});
  rels.push('<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/'+image+'"/>');
  if(i)body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  body.push('<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="1" w:lineRule="exact"/></w:pPr><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+(i+1)+'" name="Gabarito ProvaQR Página '+(i+1)+'"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="'+(i+1)+'" name="'+image+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="'+id+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>');
 }
 const sect='<w:sectPr><w:pgSz w:w="'+pgw+'" w:h="'+pgh+'"'+(landscape?' w:orient="landscape"':'')+'/><w:pgMar w:top="'+twipMargin+'" w:bottom="'+twipMargin+'" w:left="'+twipMargin+'" w:right="'+twipMargin+'" w:header="0" w:footer="0"/></w:sectPr>';
 zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdOffice" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
 zip.file('word/_rels/document.xml.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rels.join('')+'</Relationships>');
 zip.file('word/document.xml','<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="'+w+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'+body.join('')+sect+'</w:body></w:document>');
 return zip.generateAsync({type:'blob',compression:'DEFLATE'});
}
export async function generateCustomTemplate(file,project,versions,onProgress=()=>{}){
 verify(file,'Envie o modelo em branco do gabarito.');
 verify(versions?.length,'Nenhum modelo de prova foi gerado.');
 const original=await pageCanvases(file);
 verify(original.length,'O modelo em branco não contém páginas renderizáveis.');
 const results=[];
 for(let i=0;i<versions.length;i++){
  const version=versions[i];
  onProgress(i+1,versions.length);
  const card=await qrCard(project,version);
  const pages=original.map(page=>combinePage(page,card,version.id));
  const pdf=pdfFromCanvases(pages);
  const docx=await docxFromCanvases(pages);
  results.push({name:'Gabarito_Modelo_'+version.id+'.pdf',blob:pdf});
  results.push({name:'Gabarito_Modelo_'+version.id+'.docx',blob:docx});
 }
 return results;
}
