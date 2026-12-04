// ProvaQR v6.2 - Aplica QR e marcadores de leitura sobre o modelo fornecido pelo professor.
// Mantém o DOCX/PDF original e substitui apenas a área inferior reservada às respostas.
import {payload, ANSWER_RECT} from './core.js?v=5.0';
import {drawReadableCard} from './gabaritos.js?v=5.0';
import {qrDataUrl} from './exporters.js?v=5.0';

function check(ok, message) { if (!ok) throw Error(message); }
function loadImage(src) {
 return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=src;});
}
async function makeCard(project, version) {
 const qr=await loadImage(await qrDataUrl(payload(project,version.id)));
 const canvas=document.createElement('canvas');
 canvas.width=ANSWER_RECT.w;canvas.height=ANSWER_RECT.h;
 drawReadableCard(canvas.getContext('2d'),project,version,qr);
 return canvas.toDataURL('image/png');
}
function dataBytes(data) {
 const b=atob(data.split(',')[1]);
 const a=new Uint8Array(b.length);
 for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);
 return a;
}
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
function detectDocxLandscape(documentXml) {
 const pageSize=documentXml.match(/<w:pgSz\b[^>]*>/g)?.at(-1)||'';
 const w=Number(pageSize.match(/w:w="(\d+)"/)?.[1]||11906);
 const h=Number(pageSize.match(/w:h="(\d+)"/)?.[1]||16838);
 return w>h || /w:orient="landscape"/.test(pageSize);
}
function drawingXml(rel,id,x,y,width,height) {
 const emu=n=>Math.round(n*36000); // one millimeter = 36000 EMU
 return `<w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
 <wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(y)}</wp:posOffset></wp:positionV>
 <wp:extent cx="${emu(width)}" cy="${emu(height)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>
 <wp:docPr id="${id}" name="Gabarito ProvaQR QR Modelo"/><wp:cNvGraphicFramePr/>
 <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
 <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="QR-modelo-${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>
 <pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${escape(rel)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
 <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
 </pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
}
function stampPositions(landscape) {
 // A4 paisagem: duas vias lado a lado; A4 retrato: uma via.
 // Em cada via, substitui somente o quadro de marcação inferior.
 return landscape ? [{x:4,y:105,w:138,h:90.76},{x:155,y:105,w:138,h:90.76}] : [{x:15,y:161,w:180,h:118.3}];
}
async function overlayDocx(original,cardData) {
 check(window.JSZip,'Biblioteca Word/ZIP indisponível.');
 const zip=await JSZip.loadAsync(await original.arrayBuffer());
 check(zip.file('word/document.xml'),'O arquivo enviado não é um DOCX válido.');
 let doc=await zip.file('word/document.xml').async('string');
 const landscape=detectDocxLandscape(doc);
 const positions=stampPositions(landscape);
 let rels=await zip.file('word/_rels/document.xml.rels')?.async('string');
 if(!rels)rels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
 const id='rIdPqrCard_'+Math.random().toString(36).slice(2,9);
 zip.file('word/media/provaqr-cartao.png',dataBytes(cardData));
 const relationship='<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/provaqr-cartao.png"/>';
 check(rels.includes('</Relationships>'),'Relacionamentos DOCX incompatíveis.');
 zip.file('word/_rels/document.xml.rels',rels.replace('</Relationships>',relationship+'</Relationships>'));
 const type=await zip.file('[Content_Types].xml').async('string');
 zip.file('[Content_Types].xml',type.includes('Extension="png"')?type:type.replace('</Types>','<Default Extension="png" ContentType="image/png"/></Types>'));
 const drawings=positions.map((p,i)=>drawingXml(id,85000+i,p.x,p.y,p.w,p.h)).join('');
 // Inserir o elemento flutuante no início do corpo mantém todo o texto, tabela, cabeçalho e paginação originais.
 check(doc.includes('<w:body>'),'Não foi possível localizar o corpo do modelo Word.');
 doc=doc.replace('<w:body>','<w:body><w:p><w:pPr><w:spacing w:after="0"/><w:framePr w:h="1"/></w:pPr>'+drawings+'</w:p>');
 zip.file('word/document.xml',doc);
 return zip.generateAsync({type:'blob',compression:'DEFLATE'});
}
async function overlayPdf(original,cardData) {
 check(window.PDFLib?.PDFDocument,'Biblioteca de sobreposição PDF indisponível.');
 const doc=await PDFLib.PDFDocument.load(await original.arrayBuffer(),{ignoreEncryption:false});
 const png=await doc.embedPng(dataBytes(cardData));
 for(const page of doc.getPages()){
  const landscape=page.getWidth()>page.getHeight();
  const positions=stampPositions(landscape);
  const sx=page.getWidth()/(landscape?297:210),sy=page.getHeight()/(landscape?210:297);
  for(const p of positions){
   page.drawImage(png,{x:p.x*sx,y:page.getHeight()-(p.y+p.h)*sy,width:p.w*sx,height:p.h*sy});
  }
 }
 return new Blob([await doc.save()],{type:'application/pdf'});
}
export async function generateCustomTemplate(templateFile,project,versions,onProgress=()=>{}) {
 check(templateFile,'Envie o modelo de gabarito em branco para aplicar o QR Code.');
 check(/\.(docx|pdf)$/i.test(templateFile.name),'Envie o modelo em DOCX ou PDF.');
 const isWord=/\.docx$/i.test(templateFile.name);
 const results=[];
 for(let i=0;i<versions.length;i++){
  const v=versions[i];onProgress(i+1,versions.length);
  const card=await makeCard(project,v);
  const blob=isWord?await overlayDocx(templateFile,card):await overlayPdf(templateFile,card);
  results.push({name:'Gabarito_Modelo_'+v.id+'.'+(isWord?'docx':'pdf'),blob});
 }
 return results;
}
