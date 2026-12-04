import {W,H,ALPHABET,CORNERS,CARD_MARKERS,ANSWER_RECT,layout,payload,escapeXml} from './core.js?v=4.1';
import {PROJECT_ID,SIGNATURES,HEADER,QUESTION_IMAGES} from './imagens-prova20.js?v=5.5';

const COLORS={ink:'#172b40',muted:'#526579',border:'#d9e2ea',teal:'#0e7490',pale:'#f4f8fa'};

export function waitForScripts(){const missing=[];if(!window.QRCode)missing.push('QR Code');if(!window.jspdf?.jsPDF)missing.push('PDF');if(!window.JSZip)missing.push('Word/ZIP');return missing;}
export function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
export async function qrDataUrl(text){
  if(!window.QRCode)throw Error('Gerador QR não carregado. Verifique sua internet.');
  const host=document.getElementById('qrHidden');host.innerHTML='';
  new window.QRCode(host,{text,width:190,height:190,colorDark:'#000000',colorLight:'#ffffff',correctLevel:window.QRCode.CorrectLevel.M});
  await new Promise(r=>setTimeout(r,100));
  const el=host.querySelector('canvas');if(el)return el.toDataURL('image/png');
  const img=host.querySelector('img');if(img?.src)return img.src;
  throw Error('Não foi possível gerar o QR Code.');
}
function loadImage(src){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=src;});}
function newCanvas(){const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;const c=canvas.getContext('2d');c.fillStyle='#ffffff';c.fillRect(0,0,W,H);return canvas;}
function roundRect(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}
function textWrap(c,str,maxWidth){
  const lines=[];for(const raw of String(str).split('\n')){let line='';for(const word of raw.split(/\s+/)){
    const next=line?line+' '+word:word;
    if(line&&c.measureText(next).width>maxWidth){lines.push(line);line=word;}else line=next;
  }lines.push(line);}
  return lines;
}
// v5.5: impressão da avaliação em DUAS colunas. O cartão óptico é gerado
// separadamente por gabaritos.js (2 cartões por A4 paisagem), como solicitado.
// Nenhuma coordenada de marcação/correção do leitor foi alterada.
const EXAM={
  mx:65,
  gap:35,
  colWidth:(W-2*65-35)/2,
  topFirst:300,
  topOther:190,
  bottom:1680,
  qSize:22.5,
  optSize:21.8,
  lineQ:27.5,
  lineOpt:26.5,
  imageWidth:515,
};
const portraitW=W;
const imageCache=new Map();
function imgLoad(src){
  if(!src)return Promise.resolve(null);
  if(imageCache.has(src))return imageCache.get(src);
  const value=new Promise((resolve,reject)=>{
    const im=new Image();
    im.onload=()=>resolve(im);
    im.onerror=()=>reject(Error('Imagem da atividade não pôde ser carregada.'));
    im.src=src;
  });
  imageCache.set(src,value);
  return value;
}
function approvedBank(project){
  // Não aplicar imagens da prova escolar a atividades diferentes que tenham IDs q01...q20.
  if(!project||project.id!==PROJECT_ID||!Array.isArray(project.questions))return false;
  if(project.questions.length!==20)return false;
  return project.questions.every(q=>SIGNATURES[q.id]===q.options?.[0]);
}
function fontSpec(size,bold){
  return `${bold?'bold ':''}${size}px "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif`;
}
function breakLines(ctx,text,maxWidth,font){
  ctx.font=font;
  const lines=[];
  for(const raw of String(text||'').split(/\n/)){
    let line='';
    for(const word of raw.split(/\s+/)){
      if(!word)continue;
      const tryText=line?line+' '+word:word;
      if(line&&ctx.measureText(tryText).width>maxWidth){
        lines.push(line);line=word;
      }else line=tryText;
    }
    if(line)lines.push(line);
  }
  return lines.length?lines:[''];
}
function makeQuestion(item,index,img,ctx){
  const max=EXAM.colWidth-20;
  const opts=Array.isArray(item.options)?item.options:[];
  // Numeração visual acompanha a ordem real de cada modelo embaralhado.
  const label=String(index+1).padStart(2,'0')+'. ';
  const qLines=breakLines(ctx,label+item.text,max,fontSpec(EXAM.qSize,true));
  const altLines=opts.map((o,i)=>breakLines(ctx,`${ALPHABET[i]}) ${o}`,max-5,fontSpec(EXAM.optSize,false)));
  const width=img?Math.min(EXAM.imageWidth,max):0;
  const imageH=img?width*(img.naturalHeight||img.height)/(img.naturalWidth||img.width):0;
  const height=(qLines.length*EXAM.lineQ)+10+
      (imageH?imageH+12:0)+
      altLines.reduce((h,ls)=>h+ls.length*EXAM.lineOpt+3,0)+20;
  return{item,index,label,qLines,altLines,image:img,imageH,imageW:width,height};
}
function examHeader(ctx,project,version,page,index,total,headerImage,approved){
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
  ctx.fillStyle='#263b4f';
  if(page===0){
    if(approved&&headerImage){
      // Identidade visual original, igual à utilizada no documento aprovado.
      const pw=1100,ph=pw*(headerImage.naturalHeight||headerImage.height)/(headerImage.naturalWidth||headerImage.width);
      ctx.drawImage(headerImage,(W-pw)/2,35,pw,ph);
    }
    if(!approved){
      ctx.textAlign='center';ctx.fillStyle='#152b42';
      ctx.font=fontSpec(32,true);
      ctx.fillText(String(project.title||'AVALIAÇÃO').slice(0,80),W/2,140);
      ctx.font=fontSpec(23,false);ctx.fillText(project.teacher||'',W/2,184);
    }
    ctx.textAlign='center';ctx.fillStyle='#152b42';
    ctx.font=fontSpec(25,true);
    if(approved)ctx.fillText('ATIVIDADE COMPLEMENTAR DA APRENDIZAGEM DE CIÊNCIAS',W/2,226);
    ctx.font=fontSpec(21,false);
    ctx.fillText(`MODELO ${version.id}  •  ${project.qCount||version.questions.length} QUESTÕES  •  A, B, C, D`,W/2,263);
  }else{
    ctx.textAlign='left';ctx.font=fontSpec(23,true);
    ctx.fillText(approved?'CENTRO DE EDUCAÇÃO MUNICIPAL LUIZ MIRANDA DE OLIVEIRA':String(project.teacher||project.title||'AVALIAÇÃO').slice(0,75),EXAM.mx,100);
    ctx.font=fontSpec(21,false);
    ctx.fillText(`CONTINUAÇÃO  •  MODELO ${version.id}  •  ${project.title||'Ciências'}`,EXAM.mx,140);
  }
  ctx.fillStyle='#3a4855';ctx.fillRect(EXAM.mx,page===0?284:160,W-2*EXAM.mx,2);
  const fx=(W-EXAM.gap)/2;
  ctx.fillStyle='#cbd4df';ctx.fillRect(fx, page===0?EXAM.topFirst-2:EXAM.topOther-2,1,EXAM.bottom-(page===0?EXAM.topFirst:EXAM.topOther));
  ctx.textAlign='left';ctx.font=fontSpec(18,false);ctx.fillStyle='#657484';
  ctx.fillText(`ProvaQR  •  Modelo ${version.id}  •  Folha ${page+1}/${total}`,EXAM.mx,1712);
  ctx.textAlign='right';ctx.fillText('Marque as respostas no gabarito com QR Code correspondente.',W-EXAM.mx,1712);
  ctx.textAlign='left';
}
function renderQuestion(ctx,q,x,y){
  const mx=x+8;
  ctx.fillStyle='#172f45';ctx.font=fontSpec(EXAM.qSize,true);
  for(const text of q.qLines){ctx.fillText(text,mx,y+EXAM.lineQ);y+=EXAM.lineQ;}
  y+=10;
  if(q.image){
    ctx.drawImage(q.image,mx+Math.max(0,(EXAM.colWidth-q.imageW-15)/2),y,q.imageW,q.imageH);
    y+=q.imageH+12;
  }
  ctx.fillStyle='#25384b';ctx.font=fontSpec(EXAM.optSize,false);
  for(const lines of q.altLines){
    for(const t of lines){ctx.fillText(t,mx+3,y+EXAM.lineOpt);y+=EXAM.lineOpt;}
    y+=3;
  }
  y+=9;
  ctx.fillStyle='#dde4eb';ctx.fillRect(mx,y,EXAM.colWidth-22,1);
  return y+11;
}
function packByTwoCols(blocks){
  const groups=[];
  let k=0;
  while(k<blocks.length){
    const start=k;
    const cap=EXAM.bottom-(groups.length===0?EXAM.topFirst:EXAM.topOther);
    const cols=[[],[]];
    const heights=[0,0];
    for(let col=0;col<2&&k<blocks.length;col++){
      while(k<blocks.length&&heights[col]+blocks[k].height<=cap){
        cols[col].push(blocks[k]);
        heights[col]+=blocks[k].height;
        k++;
      }
    }
    if(k===start)throw Error(`A questão ${blocks[k].index+1} não cabe em uma coluna. Reduza o texto ou a figura dessa questão.`);
    groups.push(cols);
  }
  return groups;
}

/**
 * Retorna as páginas da prova com duas colunas, figuras do DOCX aprovado e
 * layout homogêneo para PDF e Word. Cartões QR são emitidos separadamente,
 * dois por A4 horizontal, em gabaritos.js, preservando o leitor óptico.
 */
export async function composeExam(project,version){
  if(!version?.questions?.length)throw Error('Este modelo está sem questões.');
  const approved=approvedBank(project);
  const ids=version.questions.map(q=>q.questionId||q.id);
  const srcs=ids.map(id=>approved?(QUESTION_IMAGES[id]||null):null);
  const [headerImg,...images]=await Promise.all([imgLoad(HEADER),...srcs.map(imgLoad)]);
  const tmp=newCanvas(),ctx=tmp.getContext('2d');
  const blocks=version.questions.map((q,i)=>makeQuestion(q,i,images[i],ctx));
  const groups=packByTwoCols(blocks);
  const pages=groups.map((cols,p)=>{
    const canvas=newCanvas(),c=canvas.getContext('2d');
    examHeader(c,project,version,p,0,groups.length,headerImg,approved);
    const startY=(p===0?EXAM.topFirst:EXAM.topOther);
    for(let col=0;col<2;col++){
      let y=startY;
      const x=EXAM.mx+col*(EXAM.colWidth+EXAM.gap);
      for(const block of cols[col])y=renderQuestion(c,block,x,y);
    }
    return canvas;
  });
  return{pages,columns:2,integrated:false,answerCards:'gabaritos.js',withApprovedImages:approved,
    questionCount:version.questions.length,pagesPerExam:pages.length};
}
export function questionPages(){throw Error('Use composeExam().');}

function paragraph(s,bold=false){const size=bold?24:21;return `<w:p><w:pPr><w:spacing w:after="${bold?95:65}"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="${size}"/>${bold?'<w:b/>':''}</w:rPr><w:t xml:space="preserve">${escapeXml(s)}</w:t></w:r></w:p>`;}
function imageParagraph(rId,docPr){
  const w=10980*635,h=15525*635;
  return `<w:p><w:pPr><w:spacing w:after="0" w:before="0"/></w:pPr><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${docPr}" name="Página diagramada da avaliação"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPr}" name="pagina-${docPr}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}
/** Image-backed Word preserves registration geometry during printing. */
export async function makeDocx(project,version){
  if(!window.JSZip)throw Error('Biblioteca Word não carregada.');
  const {pages}=await composeExam(project,version),zip=new window.JSZip(),rels=[],body=[];
  pages.forEach((page,index)=>{
    if(index)body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    body.push(imageParagraph(`rId${index+1}`,index+1));
    zip.file(`word/media/pagina-${index+1}.png`,page.toDataURL('image/png').split(',')[1],{base64:true});
    rels.push(`<Relationship Id="rId${index+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/pagina-${index+1}.png"/>`);
  });
  body.push('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="210" w:right="210" w:bottom="210" w:left="210" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>');
  zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  zip.file('word/document.xml',`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join('')}</w:body></w:document>`);
  return zip.generateAsync({type:'blob',compression:'DEFLATE'});
}
export async function makePdf(project,version){
  const jsPDF=window.jspdf?.jsPDF;if(!jsPDF)throw Error('Biblioteca PDF não carregada.');
  const pdf=new jsPDF({unit:'mm',format:'a4',compress:true});
  const {pages}=await composeExam(project,version);
  for(let i=0;i<pages.length;i++){if(i)pdf.addPage();pdf.addImage(pages[i].toDataURL('image/jpeg',.91),'JPEG',0,0,210,297);}
  return pdf.output('blob');
}
export async function makeBatch(project,kind,onProgress=()=>{}){
  if(!window.JSZip)throw Error('Biblioteca ZIP não carregada.');
  const zip=new window.JSZip();
  for(let i=0;i<project.versions.length;i++){
    const v=project.versions[i],file=kind==='pdf'?await makePdf(project,v):await makeDocx(project,v);
    zip.file(`Modelo_${v.id}.${kind}`,file);onProgress(i+1,project.versions.length);
  }
  return zip.generateAsync({type:'blob',compression:'DEFLATE'});
}
