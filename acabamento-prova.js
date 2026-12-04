// ProvaQR v6.8 — cartão de respostas ao final de cada avaliação, sem expor soluções.
import {renderGabaritoSingleCanvas} from './gabaritos.js?v=6.8';
export const COPYRIGHT='ProvaQR - System developed by José Roberto Amorim - Copyright © 2026.';
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function ensure(condition,message){if(!condition)throw Error(message);}
export async function appendResponseCardToExamDocx(examBlob,project,version){
 ensure(window.JSZip,'Biblioteca de documentos Word indisponível.');
 const pack=await JSZip.loadAsync(await examBlob.arrayBuffer());
 const file=pack.file('word/document.xml');ensure(file,'DOCX da prova inválido.');
 let body=await file.async('string');
 const card=await renderGabaritoSingleCanvas(project,version);
 const filename='respostas-provaqr-'+version.id+'.png',relId='rIdPQRCard_'+version.id;
 const width=7000000,height=Math.round(width*card.height/card.width);
 pack.file('word/media/'+filename,card.toDataURL('image/png').split(',')[1],{base64:true});
 const relPath='word/_rels/document.xml.rels';
 const existing=await pack.file(relPath)?.async('string');
 ensure(existing?.includes('</Relationships>'),'Relações DOCX da prova inválidas.');
 pack.file(relPath,existing.replace('</Relationships>',
  '<Relationship Id="'+relId+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/'+filename+'"/></Relationships>'));
 const types=await pack.file('[Content_Types].xml')?.async('string');
 if(types&&!types.includes('Extension="png"'))pack.file('[Content_Types].xml',types.replace('</Types>','<Default Extension="png" ContentType="image/png"/></Types>'));
 const pageBreak='<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';
 const drawing='<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>'+
  '<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">'+
  '<wp:extent cx="'+width+'" cy="'+height+'"/><wp:docPr id="98001" name="Gabarito do modelo '+esc(version.id)+'"/>'+
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
  '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="98002" name="'+filename+'"/><pic:cNvPicPr/></pic:nvPicPr>'+
  '<pic:blipFill><a:blip r:embed="'+relId+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+width+'" cy="'+height+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'+
  '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
 const end=body.lastIndexOf('<w:sectPr');
 ensure(end>=0,'Seção do Word não encontrada.');
 body=body.slice(0,end)+pageBreak+drawing+body.slice(end);
 pack.file('word/document.xml',body);
 return pack.generateAsync({type:'blob',compression:'DEFLATE'});
}
export async function installExamFooter(docxBlob){
 ensure(window.JSZip,'Biblioteca Word indisponível.');
 const pack=await JSZip.loadAsync(await docxBlob.arrayBuffer());
 const file=pack.file('word/document.xml');ensure(file,'DOCX inválido.');
 let body=await file.async('string');
 const refId='rIdPQRFooterV68',footerName='footer-provaqr.xml';
 const footerXml='<?xml version="1.0" encoding="UTF-8"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+
 '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0"/></w:pPr><w:r>'+
 '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="15"/><w:color w:val="555555"/></w:rPr>'+
 '<w:t>'+esc(COPYRIGHT)+'</w:t></w:r></w:p></w:ftr>';
 pack.file('word/'+footerName,footerXml);
 const rpath='word/_rels/document.xml.rels';let rels=await pack.file(rpath)?.async('string');
 ensure(rels?.includes('</Relationships>'),'Relações DOCX inválidas.');
 rels=rels.replace('</Relationships>','<Relationship Id="'+refId+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="'+footerName+'"/></Relationships>');
 pack.file(rpath,rels);
 const contentPath='[Content_Types].xml',original=await pack.file(contentPath)?.async('string');
 ensure(original?.includes('</Types>'),'Tipos DOCX inválidos.');
 pack.file(contentPath,original.replace('</Types>','<Override PartName="/word/'+footerName+'" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'));
 // O Word aplica o rodapé a TODAS as páginas da seção, inclusive cópias intercaladas.
 let found=false;
 body=body.replace(/<w:sectPr\b[^>]*>/g,tag=>{found=true;return tag+'<w:footerReference w:type="default" r:id="'+refId+'"/>';});
 ensure(found,'Seção final DOCX ausente.');
 pack.file('word/document.xml',body);
 return pack.generateAsync({type:'blob',compression:'DEFLATE'});
}
export async function appendResponseCardToExamPdf(examPdf,cardPdf){
 ensure(window.PDFLib?.PDFDocument,'Biblioteca PDF-Lib indisponível.');
 const exam=await PDFLib.PDFDocument.load(await examPdf.arrayBuffer());
 const card=await PDFLib.PDFDocument.load(await cardPdf.arrayBuffer());
 const pages=await exam.copyPages(card,card.getPageIndices());
 pages.forEach(p=>exam.addPage(p));
 return new Blob([await exam.save()],{type:'application/pdf'});
}
