/**
 * ProvaQR v5.4 — Gabaritos no modelo fornecido pelo professor.
 * Duas vias por A4 em paisagem, uma versão (QR diferente) em cada via.
 *
 * Regra essencial: o quadro de leitura óptica é a MESMA geometria do
 * cartão v5.3, apenas recortada e ampliada por transformação uniforme.
 * O leitor continua usando CARD_MARKERS/layout/qrInsideCard sem mudanças.
 * Não desenhar letras dentro das bolinhas: isso tornaria sua leitura ambígua.
 */
import {ANSWER_RECT,CARD_MARKERS,layout,payload,ALPHABET} from './core.js?v=5.0';
import {qrDataUrl} from './exporters.js?v=5.0';

export const GABARITO_PAGE = Object.freeze({width:3000,height:2121,halfWidth:1500,cardW:1380,cardH:907,cardY:1045});

/** Layout independente de DOM, para validar paginação de 1..100 modelos. */
export function gabaritoSheets(versions){
  if(!Array.isArray(versions)||!versions.length)return [];
  const result=[];
  for(let i=0;i<versions.length;i+=2)result.push(versions.slice(i,i+2));
  return result;
}

function createCanvas(width,height){
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const c=canvas.getContext('2d');
  c.fillStyle='#fff';c.fillRect(0,0,width,height);
  return canvas;
}
function roundRect(c,x,y,w,h,r){
  c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y,r);c.arcTo(x,y+h,x,y,r);c.closePath();
}
function line(c,x1,y1,x2,y2,color='#323232',thickness=2){c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.lineWidth=thickness;c.strokeStyle=color;c.stroke();}
function drawWrap(c,text,x,y,maxWidth,lineHeight=34){
  const words=String(text).trim().split(/\s+/);let current='';
  for(const word of words){const next=current?current+' '+word:word;
    if(current&&c.measureText(next).width>maxWidth){c.fillText(current,x,y);y+=lineHeight;current=word;}
    else current=next;
  }
  if(current){c.fillText(current,x,y);y+=lineHeight;}
  return y;
}
function loadImage(src){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=src;});}

/** O cartão é desenhado nas coordenadas históricas do scanner e depois recortado. */
export function drawReadableCard(c,project,version,qr){
  const R=ANSWER_RECT,model=layout(project.qCount,project.aCount);
  c.fillStyle='#fff';c.fillRect(0,0,R.w,R.h);
  c.save();c.translate(-R.x,-R.y);
  c.fillStyle='#fff';c.strokeStyle='#404040';c.lineWidth=2;
  c.strokeRect(R.x+3,R.y+3,R.w-6,R.h-6);
  // Respiro branco intencional: isolamos o QR das marcas óticas.
  c.fillStyle='#fff';c.fillRect(R.x+80,R.y+10,175,170);
  const smoothing=c.imageSmoothingEnabled;c.imageSmoothingEnabled=false;
  c.drawImage(qr,R.x+94,R.y+22,144,144);c.imageSmoothingEnabled=smoothing;
  c.textAlign='left';c.fillStyle='#101010';
  c.font='bold 31px Arial';c.fillText(`MODELO ${version.id}`,R.x+266,R.y+53);
  c.font='bold 24px Arial';c.fillText(`${project.qCount} QUESTÕES  •  ${project.aCount} ALTERNATIVAS`,R.x+266,R.y+96);
  c.font='21px Arial';c.fillText('Preencha completamente uma bolinha por questão.',R.x+266,R.y+133);
  line(c,R.x+70,R.y+175,R.x+R.w-70,R.y+175,'#777',2);
  // Números 1–10 e 11–20 para uma prova de 20 questões.
  const columns=model.columns===1?[model.cells]:[
    model.cells.filter(q=>q.col===0),model.cells.filter(q=>q.col===1)
  ];
  c.fillStyle='#0b0b0b';c.textAlign='center';c.font='bold 20px Arial';
  for(const group of columns){
    if(!group.length)continue;
    for(let j=0;j<project.aCount;j++)c.fillText(ALPHABET[j],group[0].bubbles[j].x,R.y+200);
  }
  for(const row of model.cells){
    c.fillStyle='#111';c.font='bold 21px Arial';c.textAlign='right';
    c.fillText(String(row.number).padStart(2,'0'),row.numX+17,row.y+7);
    // Círculos vazios, para não gerar falso preenchimento no scanner.
    for(const bubble of row.bubbles){
      c.beginPath();c.arc(bubble.x,bubble.y,bubble.radius,0,Math.PI*2);
      c.lineWidth=2.6;c.strokeStyle='#101010';c.stroke();
    }
  }
  c.fillStyle='#353535';c.textAlign='center';c.font='17px Arial';
  c.fillText('Na correção, enquadre o QR, os 4 quadrados e todas as respostas.',R.x+R.w/2,R.y+R.h-12);
  // 4 marcadores no formato e posições já reconhecidos pelo ProvaQR 5.3.
  c.fillStyle='#000';
  for(const p of CARD_MARKERS)c.fillRect(p.x-20,p.y-20,40,40);
  c.restore();
}

/** Preparar uma única via para a folha paisagem. */
export function drawGabaritoHalf(c,side,project,version,qr){
  const x=side*GABARITO_PAGE.halfWidth,center=x+GABARITO_PAGE.halfWidth/2;
  c.save();c.textBaseline='alphabetic';c.textAlign='left';
  c.fillStyle='#fff';c.fillRect(x,0,GABARITO_PAGE.halfWidth,GABARITO_PAGE.height);
  c.strokeStyle='#434343';c.lineWidth=3;
  c.strokeRect(x+34,42,1432,239);
  c.fillStyle='#111';c.font='bold 40px Arial';c.textAlign='center';
  c.fillText('CENTRO DE EDUCAÇÃO MUNICIPAL',center,82);
  c.fillText('LUIZ MIRANDA DE OLIVEIRA',center,122);
  c.textAlign='left';c.font='34px Arial';
  c.fillText('Aluno(a):',x+64,166);line(c,x+205,170,x+1390,170,'#333',2);
  c.font='31px Arial';
  c.fillText('Ano/Série: _____',x+64,211);
  c.fillText('Turma: _____',x+400,211);
  c.fillText('Turno: __________',x+710,211);
  c.fillText('Data: ___/___/____',x+1100,211);
  c.fillText('Professor(a):',x+64,256);line(c,x+268,260,x+945,260,'#333',2);
  if(String(project.teacher||'').trim()){
    const name=String(project.teacher).trim();
    c.save();c.font='27px Arial';c.fillStyle='#111';c.textAlign='left';
    c.fillText(name,x+280,252,655);c.restore();
  }
  c.fillText('Nota: ______',x+1060,256);
  c.textAlign='center';c.font='bold 35px Arial';c.fillText('INSTRUÇÕES',center,343);
  c.textAlign='left';c.fillStyle='#171717';c.font='34px Arial';
  const directions=[
    '1. Leia com atenção antes de responder.',
    '2. Aguarde a orientação do(a) professor(a) antes de começar.',
    '3. Use caneta azul ou preta para preencher este gabarito.',
    '4. Cada questão tem uma ÚNICA resposta: pinte todo o círculo.',
    '5. Resposta em branco ou dupla marcação vale zero.',
    '6. Ao terminar, confira todas as marcações com cuidado.'
  ];
  let iy=402;
  for(const instruction of directions){iy=drawWrap(c,instruction,x+72,iy,1356,51)+16;}
  c.font='32px Arial';
  c.fillText('Exemplo: questão 01',x+74,iy+22);
  const x0=x+502,y0=iy+13;
  for(let a=0;a<4;a++){
    const xx=x0+a*74;
    c.beginPath();c.arc(xx,y0+1,22,0,Math.PI*2);c.strokeStyle='#222';c.lineWidth=3;c.stroke();
    if(a===0){c.fillStyle='#151515';c.beginPath();c.arc(xx,y0+1,17,0,Math.PI*2);c.fill();}
    c.fillStyle=a===0?'#fff':'#111';c.textAlign='center';c.font='bold 24px Arial';c.fillText(ALPHABET[a],xx,y0+8);
  }
  c.textAlign='left';c.fillStyle='#111';
  c.font='32px Arial';c.fillText('Pinte todo o círculo da alternativa escolhida.',x+72,iy+82);
  // O título fica acima do cartão. As marcas e QR ficam dentro do cartão.
  c.font='bold 40px Arial';c.textAlign='center';
  c.fillText('GABARITO DE CIÊNCIAS',center,965);
  c.font='bold 25px Arial';
  c.fillText(`MODELO ${version.id}`,center,1005);
  const card=createCanvas(ANSWER_RECT.w,ANSWER_RECT.h),cm=card.getContext('2d');
  drawReadableCard(cm,project,version,qr);
  const dx=x+(GABARITO_PAGE.halfWidth-GABARITO_PAGE.cardW)/2;
  c.imageSmoothingEnabled=true;
  c.drawImage(card,dx,GABARITO_PAGE.cardY,GABARITO_PAGE.cardW,GABARITO_PAGE.cardH);
  // Abaixo da instrução de leitura do QR; fora da área crítica das bolinhas.
  c.font='19px Arial';c.fillStyle='#444';c.textAlign='center';
  c.fillText('ProvaQR - System developed by José Roberto Amorim - Copyright © 2026.',center,2016,1390);
  c.restore();
}

export async function makeGabaritosPdf(project,versions=project.versions,onProgress=()=>{}){
  const jsPDF=window.jspdf?.jsPDF;
  if(!jsPDF)throw Error('Biblioteca PDF não carregada. Atualize a página e tente novamente.');
  if(!Array.isArray(versions)||!versions.length)throw Error('Gere ou importe primeiro os modelos da avaliação.');
  if(versions.some(v=>!v?.id))throw Error('Há um modelo sem identificação válida.');
  if(project.aCount>8||project.aCount<2||project.qCount>40||project.qCount<1)
    throw Error('Número de questões ou alternativas fora dos limites do ProvaQR.');
  const pages=gabaritoSheets(versions);
  const pdf=new jsPDF({unit:'mm',format:'a4',orientation:'landscape',compress:true});
  for(let i=0;i<pages.length;i++){
    if(i)pdf.addPage('a4','landscape');
    const page=createCanvas(GABARITO_PAGE.width,GABARITO_PAGE.height);
    const c=page.getContext('2d');
    for(let j=0;j<pages[i].length;j++){
      const v=pages[i][j];
      const url=await qrDataUrl(payload(project,v.id));
      const qr=await loadImage(url);
      drawGabaritoHalf(c,j,project,v,qr);
    }
    c.save();c.setLineDash([9,8]);line(c,GABARITO_PAGE.halfWidth,45,GABARITO_PAGE.halfWidth,GABARITO_PAGE.height-45,'#98A8BA',3);c.restore();
    // PNG conserva as bordas do QR; JPEG introduz artefatos que dificultam a leitura.
    pdf.addImage(page.toDataURL('image/png'),'PNG',0,0,297,210,undefined,'FAST');
    onProgress(Math.min((i+1)*2,versions.length),versions.length);
  }
  return pdf.output('blob');
}


/** Uma via em A4 retrato, mesmo desenho óptico e QR do PDF oficial em lote. */
export async function renderGabaritoSingleCanvas(project,version){
 const page=createCanvas(GABARITO_PAGE.halfWidth,GABARITO_PAGE.height);
 const qr=await loadImage(await qrDataUrl(payload(project,version.id)));
 drawGabaritoHalf(page.getContext('2d'),0,project,version,qr);
 return page;
}

/** Um DOCX por modelo, com impressão A4 retrato e tamanho fixo (não altera o desenho QR). */
export async function makeGabaritoDocx(project,version){
 if(!window.JSZip)throw Error('Biblioteca DOCX/ZIP indisponível.');
 const canvas=await renderGabaritoSingleCanvas(project,version);
 const zip=new JSZip(),png=canvas.toDataURL('image/png').split(',')[1];
 // A imagem ocupa a área útil do A4, com margem de segurança de 3 mm.
 const emuW=7000000,emuH=Math.round(emuW*canvas.height/canvas.width);
 zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rOffice" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
 zip.file('word/_rels/document.xml.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rGabarito" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/gabarito.png"/></Relationships>');
 const drawing='<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+emuW+'" cy="'+emuH+'"/><wp:docPr id="1" name="Gabarito QR modelo '+version.id+'"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="Gabarito.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rGabarito" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+emuW+'" cy="'+emuH+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
 const section='<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="360" w:bottom="360" w:left="360" w:right="360" w:header="0" w:footer="0"/></w:sectPr>';
 zip.file('word/document.xml','<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+drawing+section+'</w:body></w:document>');
 zip.file('word/media/gabarito.png',png,{base64:true});
 return zip.generateAsync({type:'blob',compression:'DEFLATE'});
}

/** PDF individual A4 retrato, sem deformar o cartão do leitor. */
export async function makeGabaritoPdfIndividual(project,version){
 const Pdf=window.jspdf?.jsPDF;
 if(!Pdf)throw Error('Biblioteca PDF indisponível.');
 const canvas=await renderGabaritoSingleCanvas(project,version);
 const pdf=new Pdf({unit:'mm',format:'a4',orientation:'portrait',compress:true});
 pdf.addImage(canvas.toDataURL('image/png'),'PNG',0,0,210,297,undefined,'FAST');
 return pdf.output('blob');
}

/** Cartão compacto para ficar depois da última questão, sem página A4 inteira. */
export async function renderCompactOpticalCard(project,version){
 const qr=await loadImage(await qrDataUrl(payload(project,version.id)));
 const card=createCanvas(ANSWER_RECT.w,ANSWER_RECT.h);
 const ctx=card.getContext('2d');
 drawReadableCard(ctx,project,version,qr);
 // O cartão anexo tem 128 mm de largura; o QR padrão de 144 px ficava com
 // cerca de 17 mm impressos e perdia legibilidade em câmeras mais distantes.
 // Aumentar SÓ o QR anexo, mantendo as quatro marcas e todas as bolinhas.
 // O retângulo começa após o marcador superior esquerdo (x=14..54).
 ctx.fillStyle='#fff';
 ctx.fillRect(63,5,198,196);
 const smoothing=ctx.imageSmoothingEnabled;
 ctx.imageSmoothingEnabled=false;
 // 176 pixels = ~21 mm no cartão impresso de 128 mm: espaço em branco
 // suficiente entre QR, bordas e quadrado de registro superior esquerdo.
 ctx.drawImage(qr,78,14,176,176);
 ctx.imageSmoothingEnabled=smoothing;
 return card.toDataURL('image/png');
}
