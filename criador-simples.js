// ProvaQR v6 — Fluxo simplificado; usa as funções de versões e cartões do projeto original.
import {makeId,generateVersions,ALPHABET,escapeXml} from './core.js';
import {renderCompactOpticalCard} from './gabaritos.js?v=6.9.3';
import {preserveOriginalDocxHeader,preservePdfHeaderAsDocx} from './cabecalho-original.js?v=6.9';
import {captureOriginalHeader} from './render-documento.js?v=6.9';
import {prepareEducatorHeader} from './educador-cabecalho.js?v=6.9.2';
import {balancedPrintOrder,mergeDocxCopies,mergePdfCopies} from './lote-impressao.js?v=6.9';
import {consolidatedAnswerKeys} from './gabaritos-lote.js?v=6.8.1';

import {initializeCloudClient} from './cloud-sync.js?v=5.2';
import {registerProject,syncProjects,projectSaveStatus} from './project-store.js?v=1';

const $ = (id)=>document.getElementById(id);
const safe = (value)=>String(value??'');
const slug = s=>safe(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,45);
let zipReady=null;
let importState=null;
let cloudClient=null;
let lastSavedProject=null;

async function teacherAccount(){
 try{
  cloudClient ||= initializeCloudClient();
  if(!cloudClient)return null;
  const {data,error}=await cloudClient.auth.getSession();
  if(error)throw error;
  return data.session?.user?.id||null;
 }catch(error){console.error(error);return null;}
}

async function sendProjects(owner){
 if(!owner||!cloudClient||!navigator.onLine)return null;
 try{return await syncProjects(cloudClient,owner);}
 catch(error){console.error('Sincronização de avaliações',error);return null;}
}

async function retryProjects(){
 const owner=await teacherAccount();
 const saved=lastSavedProject;
 if(!owner)return;
 const records=await sendProjects(owner);
 if(records&&saved?.owner===owner&&saved===lastSavedProject){
  $('projectSaveStatus').textContent=records.some(row=>row.project.id===saved.id&&!row.pending)
   ? projectSaveStatus('cloud')
   : 'A conta já tem três avaliações mais recentes. O JSON deste lote está no ZIP.';
 }
}

window.addEventListener('online',()=>void retryProjects());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void retryProjects();});
void retryProjects();
function status(id,message,kind=''){const el=$(id);el.textContent=message;el.className='status '+kind;}
function required(condition,message){if(!condition)throw Error(message);}
function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function strip(s){return safe(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();}

async function readPdf(file){
 required(window.pdfjsLib,'Biblioteca PDF indisponível; verifique a conexão.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
 let text='';
 for(let p=1;p<=pdf.numPages;p++){
  const page=await pdf.getPage(p),content=await page.getTextContent(),width=page.view[2]-page.view[0];
  const items=content.items.filter(it=>it.str?.trim()).map(it=>({s:it.str,x:it.transform[4],y:it.transform[5]}));
  const split=items.filter(it=>it.x>width*.53).length>10 && items.filter(it=>it.x<width*.46).length>10;
  const groups=split?[items.filter(it=>it.x<width*.52),items.filter(it=>it.x>=width*.52)]:[items];
  for(const group of groups){group.sort((a,b)=>Math.abs(a.y-b.y)>2?b.y-a.y:a.x-b.x);let lastY=null;
   for(const it of group){text+=lastY===null?'':Math.abs(lastY-it.y)>2?'\n':' ';text+=it.s;lastY=it.y;}
   text+='\n';
  }
 }
 required(text.trim().length>20,'O PDF não contém texto selecionável suficiente. Envie um DOCX ou utilize OCR antes de importar.');
 return {text,images:[]};
}
async function readDocx(file){
 required(window.mammoth,'Biblioteca DOCX indisponível; verifique a conexão.');
 const bytes=await file.arrayBuffer();
 const raw=await mammoth.extractRawText({arrayBuffer:bytes});
 const html=await mammoth.convertToHtml({arrayBuffer:bytes});
 const root=document.createElement('div');root.innerHTML=html.value;
 const images=[];const lines=[];
 // Captura as figuras do Word para serem inseridas como OBJETOS, não páginas rasterizadas.
 for(const block of root.querySelectorAll('p,h1,h2,h3,li')){
  // Preserve a ordem dos parágrafos dentro de tabelas de duas colunas.
  // Evita agregar a célula inteira, o que apagava quebras entre as questões.
  if(block.closest('li') && block.tagName!=='LI')continue;
  const content=safe(block.textContent).trim();
  if(content)lines.push(content);
  for(const img of block.querySelectorAll('img[src^="data:image/"]')){
   const n=images.push(img.src)-1;
   lines.push(`[[PROVAQR_IMAGEM_${n}]]`);
  }
 }
 const text=lines.join('\n')||raw.value;
 return {text,images};
}
async function readInput(file){
 required(file,'Envie a atividade original.');
 if(/\.docx$/i.test(file.name))return await readDocx(file);
 if(/\.pdf$/i.test(file.name))return await readPdf(file);
 if(/\.(txt|csv)$/i.test(file.name))return {text:await file.text(),images:[]};
 throw Error('Formato não suportado: '+file.name);
}
// Aceita questões de 1 a 40 (banco pode conter até 200). Converte apenas conteúdo identificado;
// nunca inclui questões fictícias ou exemplos no banco real.
export function parseQuestionBank(raw,count,images=[]){
 const lines=safe(raw).replace(/\r/g,'').replace(/\u00a0/g,' ').split('\n').map(s=>s.trim()).filter(Boolean);
 const questions=[];let current=null,option=-1;
 // Multiple alternatives can occur in one Word paragraph, e.g. "A) ... B) ...".
 // Only treat uppercase A-H as inline labels to avoid splitting "a) ... b) ..." within a response.
 const marker=/(?:^|\s)([A-H])\s*[).:-]\s*/g;
 for(const line of lines){
  let rest=line;
  const m=rest.match(/^(?:QUEST[AÃ]O\s*)?(\d{1,3})\s*[.)\-:]\s*(.*)$/i);
  if(m){
   const number=Number(m[1]);
   if(number>200){current=null;continue;}
   current={id:makeId(),number,text:'',options:Array(count).fill(''),answer:-1,figures:[]};
   questions.push(current);option=-1;rest=m[2];
  }
  if(!current)continue;
  const img=rest.match(/^\[\[PROVAQR_IMAGEM_(\d+)\]\]$/);
  if(img){if(images[+img[1]])current.figures.push(images[+img[1]]);continue;}
  if(rest==='[[PROVAQR_CELULA_FIM]]'){current=null;option=-1;continue;}
  const marks=[...rest.matchAll(marker)].filter(x=>ALPHABET.indexOf(x[1])<count);
  if(!marks.length){
   if(option>=0)current.options[option]+=(current.options[option]?' ':'')+rest;
   else current.text+=(current.text?' ':'')+rest;
   continue;
  }
  const before=rest.slice(0,marks[0].index).trim();
  if(before){
   if(option>=0)current.options[option]+=(current.options[option]?' ':'')+before;
   else current.text+=(current.text?' ':'')+before;
  }
  for(let i=0;i<marks.length;i++){
   option=ALPHABET.indexOf(marks[i][1]);
   const end=i+1<marks.length?marks[i+1].index:rest.length;
   const content=rest.slice(marks[i].index+marks[i][0].length,end).trim();
   current.options[option]+=(current.options[option]&&content?' ':'')+content;
  }
 }
 // DOCX with two-column tables may expose questions in visual table order (1, 4, 2, 5...).
 // Restore numeric order BEFORE associating answer-key indices or shuffling versions.
 questions.sort((a,b)=>a.number-b.number);
 const unique=[];const seen=new Set();const duplicates=[];
 for(const q of questions){if(seen.has(q.number))duplicates.push(q.number);else{unique.push(q);seen.add(q.number);}}
 const invalid=unique.filter(q=>!q.text.trim()||q.options.some(s=>!s.trim()));
 return {questions:unique.filter(q=>!invalid.includes(q)),detected:questions.length,rejected:invalid.length+duplicates.length,
   incomplete:invalid.map(q=>({number:q.number,empty:q.options.map((t,i)=>t.trim()?null:ALPHABET[i]).filter(Boolean)})),duplicates};
}
// Interpreta formatos 1-A, 1. A, 1: A, "01 A" ou sequências "A C D B".
export function parseAnswerKey(raw,n,options){
 const text=safe(raw).replace(/\r/g,' ').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const allowed=ALPHABET.slice(0,options);
 const pairs=[...text.matchAll(/(?:^|[\s,;|])(?:Q(?:UESTAO)?\s*)?0*(\d{1,3})\s*[.):-]?\s*([A-H])\b/g)];
 const found=new Map();let duplicated=false;
 for(const match of pairs){const index=+match[1];if(index<1||index>n||!allowed.includes(match[2]))continue;
  if(found.has(index)&&found.get(index)!==match[2])duplicated=true;
  found.set(index,match[2]);}
 if(duplicated)throw Error('Gabarito com respostas conflitantes para a mesma questão.');
 if(found.size===n)return Array.from({length:n},(_,i)=>allowed.indexOf(found.get(i+1)));
 // Não interpretar automaticamente letras soltas de um texto narrativo como respostas.
 const minimal=text.replace(/\bGABARITO\b|\bRESPOSTAS\b|\bCORRETAS\b/g,' ').replace(/[^A-H\s,;|]/g,' ').trim();
 const letters=minimal.split(/[\s,;|]+/).filter(Boolean);
 if(letters.length===1 && letters[0].length===n && [...letters[0]].every(c=>allowed.includes(c)))return [...letters[0]].map(c=>allowed.indexOf(c));
 if(letters.length===n&&letters.every(s=>s.length===1&&allowed.includes(s)))return letters.map(s=>allowed.indexOf(s));
 throw Error(`O gabarito tem ${found.size} respostas numeradas reconhecidas, mas são necessárias ${n}. Informe, por exemplo: 1-A, 2-C, 3-D...`);
}
const xmlText=s=>escapeXml(s);
const p=(text,bold=false,spaceAfter=0,keepNext=false)=>`<w:p><w:pPr><w:spacing w:before="0" w:after="${spaceAfter}" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/>${bold?'<w:b/>':''}</w:rPr><w:t xml:space="preserve">${xmlText(text)}</w:t></w:r></w:p>`;
function imageXml(rId,n,cx,cy){return `<w:p><w:pPr><w:spacing w:after="75"/><w:keepNext/><w:keepLines/></w:pPr><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Figura da questão ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="figura-${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;}
async function sizeOfDataUrl(src){return await new Promise((resolve)=>{const im=new Image();im.onload=()=>resolve({w:im.naturalWidth,h:im.naturalHeight});im.onerror=()=>resolve({w:500,h:400});im.src=src;});}
export async function createEditableDocx(project,version,figuresById){
 required(window.JSZip,'Biblioteca ZIP/Word indisponível.');
 const zip=new JSZip(),body=[],media=[],rels=[];
 const header=`${p(project.title,true,20)}${p(`EDUCADOR(A): ${project.teacher||'________________'}   |   Modelo ${version.id}   |   Valor: ${project.examValue} pontos`,false,15)}${p('Aluno(a): ___________________________________   Turma: __________  Data: ____/____/____',false,25)}`;
 for(let i=0;i<version.questions.length;i++){
  const q=version.questions[i];
  body.push(p(`${i+1}. ${q.text}`,true,20,false));
  for(const imageSrc of figuresById.get(q.questionId)||[]){
   const match=imageSrc.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);
   if(!match)continue;
   const ext=match[1].toLowerCase()==='png'?'png':'jpeg';
   const id=media.length+1,relId=`rIdImg${id}`,name=`figura-${id}.${ext}`;
   const sz=await sizeOfDataUrl(imageSrc);const width=1900000,height=Math.min(1120000,Math.round(width*sz.h/sz.w));
   media.push({name,base64:match[2]});
   rels.push(`<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`);
   body.push(imageXml(relId,id,width,Math.min(height,4200000)));
  }
  q.options.forEach((option,j)=>body.push(p(`${ALPHABET[j]}) ${option}`,false,j===q.options.length-1?50:0,false)));
 }
 // O Word recria automaticamente as duas colunas, e cada texto e figura permanece editável.
 body.push('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1260" w:right="900" w:bottom="800" w:left="900" w:header="280" w:footer="280" w:gutter="0"/><w:cols w:num="2" w:space="300"/></w:sectPr>');
 zip.file('[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>`);
 zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
 rels.push('<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>');
 zip.file('word/_rels/document.xml.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
 // Add a headerReference to the section properties rather than into the body text.
 body[body.length-1]=body[body.length-1].replace('<w:sectPr>','<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/>');
 zip.file('word/document.xml',`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join('')}</w:body></w:document>`);
 zip.file('word/header1.xml',`<?xml version="1.0" encoding="UTF-8"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${header}</w:hdr>`);
 media.forEach(img=>zip.file('word/media/'+img.name,img.base64,{base64:true}));
 return await zip.generateAsync({type:'blob',compression:'DEFLATE'});
}
export async function createExamPdf(project,version,figuresById=new Map(),originalHeader){
 const jsPDF=window.jspdf?.jsPDF;required(jsPDF,'Biblioteca PDF indisponível.');
 required(originalHeader?.data&&Number.isFinite(originalHeader.ratio),'Não foi possível preservar o cabeçalho original no PDF.');
 const doc=new jsPDF({unit:'mm',format:'a4',compress:true});
 const margin=14,bottom=278,gap=7,colWidth=(210-margin*2-gap)/2;
 const headerW=182,headerH=Math.min(53,Math.max(15,headerW*originalHeader.ratio));
 const firstTop=12+headerH+12;
 let page=1,col=0,y=firstTop,top=firstTop;
 const drawHeader=()=>{
  doc.setDrawColor(80,80,80);doc.setLineWidth(0.25);
  doc.line(105,page===1?firstTop-5:22,105,bottom);
  if(page===1){
   doc.addImage(originalHeader.data,'PNG',14,10,headerW,headerH,undefined,'FAST');
   doc.setFont('helvetica','bold');doc.setFontSize(11);
   doc.text('MODELO '+version.id,196,headerH+15,{align:'right'});
   // EDUCADOR(A) é preenchido no próprio cabeçalho original antes de renderizar.
   doc.setDrawColor(180);doc.line(14,firstTop-4,196,firstTop-4);
  }else{
   doc.setFont('helvetica','bold');doc.setFontSize(10);
   doc.text(safe(project.title).slice(0,65)+' — MODELO '+version.id,14,15);
   doc.line(14,19,196,19);
  }
 };
 const nextCol=()=>{
  if(col===0){col=1;y=top;return;}
  col=0;page++;doc.addPage();top=25;y=top;drawHeader();
 };
 drawHeader();
 for(let i=0;i<version.questions.length;i++){
  const q=version.questions[i];
  doc.setFont('helvetica','bold');doc.setFontSize(9);
  const prompt=doc.splitTextToSize((i+1)+'. '+q.text,colWidth-2);
  const optLines=q.options.map((option,a)=>doc.splitTextToSize(ALPHABET[a]+') '+option,colWidth-2));
  const figures=(figuresById.get(q.questionId)||[]).filter(im=>/^data:image\/(?:png|jpe?g);base64,/i.test(im));
  const dims=[];
  for(const img of figures){
   const size=await sizeOfDataUrl(img),w=colWidth-6,h=Math.min(58,w*(size.h/size.w));
   dims.push({img,w,h});
  }
  const estimate=(prompt.length+optLines.reduce((n,lines)=>n+lines.length,0))*4.15+8+dims.reduce((n,x)=>n+x.h+3,0);
  if(y+estimate>bottom && y>top+1)nextCol();
  const xx=margin+col*(colWidth+gap);
  doc.setFont('helvetica','bold');
  if(y+prompt.length*4.15>bottom)nextCol();
  doc.text(prompt,margin+col*(colWidth+gap),y);y+=prompt.length*4.15+2;
  for(const {img,w,h} of dims){
   if(y+h+3>bottom)nextCol();
   doc.addImage(img,/^data:image\/png/i.test(img)?'PNG':'JPEG',margin+col*(colWidth+gap),y,w,h);
   y+=h+3;
  }
  doc.setFont('helvetica','normal');
  for(const opt of optLines){
   if(y+opt.length*4.15+2>bottom)nextCol();
   doc.text(opt,margin+col*(colWidth+gap),y);
   y+=opt.length*4.15+1;
  }
  y+=4;
 }
 // Cartão QR compacto após a última questão, na mesma página quando houver espaço.
 const card=await renderCompactOpticalCard(project,version);
 const cardW=128,cardH=cardW*702/1068;
 const roomStart=y+7;
 const canFit=col===0 && roomStart+cardH<=bottom-4;
 if(!canFit){doc.addPage();page++;top=24;y=top;}
 // A página exclusiva do cartão não recebe a linha vertical das questões.
 doc.addImage(card,'PNG',41,canFit?roomStart:30,cardW,cardH,undefined,'FAST');
 const copyright='ProvaQR - System developed by José Roberto Amorim - Copyright © 2026.';
 for(let n=1;n<=doc.getNumberOfPages();n++){
  doc.setPage(n);doc.setFont('helvetica','normal');doc.setFontSize(7);
  doc.setTextColor(75,75,75);doc.text(copyright,105,292,{align:'center'});
 }
 return doc.output('blob');
}
async function process(){
 const button=$('process');button.disabled=true;zipReady=null;$('downloadAgain').disabled=true;
 try{
  required(window.JSZip&&window.jspdf?.jsPDF&&window.QRCode,'Uma ou mais bibliotecas não carregaram. Confirme sua conexão com a internet.');
  const file=$('examFile').files[0],qCount=Number($('qCount').value),aCount=Number($('aCount').value),vCount=Number($('vCount').value),examValue=Number($('examValue').value),totalCopies=Number($('copiesCount').value);
  required(file,'Selecione o DOCX ou PDF da avaliação.');
  required(Number.isInteger(qCount)&&qCount>=1&&qCount<=40,'Questões por prova: 1 a 40.');
  required(Number.isInteger(aCount)&&aCount>=2&&aCount<=8,'Alternativas: 2 a 8.');
  required(Number.isInteger(vCount)&&vCount>=1&&vCount<=100,'Versões: 1 a 100.');
  required(Number.isFinite(examValue)&&examValue>0&&examValue<=100,'Valor da prova: maior que zero, até 100 pontos.');
  required(Number.isInteger(totalCopies)&&totalCopies>=1&&totalCopies<=500,'Informe entre 1 e 500 atividades para a turma.');
  status('importStatus','Lendo a atividade e localizando as questões...');
  const document=await readInput(file);
  const parsed=parseQuestionBank(document.text,aCount,document.images);
  const errors=[...(parsed.incomplete||[]).map(x=>`Questão ${x.number}: faltam ${x.empty.join(', ')||'enunciado'}`),...(parsed.duplicates||[]).map(n=>`Questão ${n} repetida`)];
  required(parsed.questions.length>=qCount,
   `O ProvaQR encontrou ${parsed.detected} questões, mas conseguiu ler ${parsed.questions.length} completas. ${errors.join(' · ')}. Não são criadas questões de demonstração.`);
  const numbering=parsed.questions.slice(0,qCount).map(q=>q.number);
  required(numbering.every((n,i)=>n===i+1),
   `A numeração não é contínua de 1 a ${qCount}. Questões reconhecidas: ${numbering.join(', ')}. Confira os números no arquivo.`);
  const sourceKeyFile=$('answerFile').files[0];
  required(sourceKeyFile,'Envie o gabarito respondido com todas as alternativas corretas.');
  const templateFile=$('templateFile')?.files?.[0]||null;
  const key=await readInput(sourceKeyFile);
  const answerIndices=parseAnswerKey(key.text,parsed.questions.length,aCount);
  parsed.questions.forEach((q,i)=>q.answer=answerIndices[i]);
  const figuresById=new Map(parsed.questions.map(q=>[q.id,q.figures]));
  const questions=parsed.questions.map(({figures,number,...q})=>q);
  const project={id:makeId(),title:$('title').value.trim()||'Avaliação',teacher:$('teacher').value.trim(),qCount,aCount,vCount,examValue,shuffleChoices:$('shuffleChoices').checked,questions,versions:[]};
  project.versions=generateVersions(project);
  importState={project,figuresById};
  $('preview').hidden=false;$('preview').textContent=questions.slice(0,3).map((q,i)=>`${i+1}. ${q.text}\n${q.options.map((x,j)=>`${ALPHABET[j]}) ${x}`).join('\n')}\nResposta: ${ALPHABET[q.answer]}`).join('\n\n')+'\n\n(Prévia das três primeiras questões; confira o arquivo gerado.)';
  status('importStatus',`${parsed.questions.length} questões reconhecidas (${parsed.rejected} incompletas). Respostas lidas do gabarito respondido; modelo em branco carregado para receber QR Code.`, 'ok');
  const zip=new JSZip();
  status('resultStatus','Preenchendo o campo EDUCADOR(A) no cabeçalho original...');
  const edited=await prepareEducatorHeader(file,project.teacher);
  const activitySource=edited.file;
  const teacherFallback=edited.done?'':project.teacher;
  if(project.teacher && !edited.done){
   status('importStatus','Campo EDUCADOR(A) em imagem não identificado automaticamente; usando o cabeçalho original sem inserir linha adicional. Verifique o arquivo antes de imprimir.','warn');
  }
  const originalHeader=await captureOriginalHeader(activitySource,teacherFallback);
  const examDocx=new Map(),examPdf=new Map();
  for(let i=0;i<project.versions.length;i++){
   const version=project.versions[i];
   status('resultStatus',`Gerando os quatro modelos: ${i+1}/${project.versions.length}...`);
   const basic=await createEditableDocx(project,version,figuresById);
   const output=/\.docx$/i.test(activitySource.name)
    ? await preserveOriginalDocxHeader(activitySource,basic,version.id,teacherFallback)
    : await preservePdfHeaderAsDocx(activitySource,basic,version.id,teacherFallback);
   examDocx.set(version.id,output);
   examPdf.set(version.id,await createExamPdf(project,version,figuresById,originalHeader));
  }
  const order=balancedPrintOrder(project.versions,totalCopies);
  const distribution=project.versions.map(v=>v.id+': '+order.filter(id=>id===v.id).length).join(' · ');
  status('resultStatus',`Montando as ${totalCopies} atividades em ordem misturada...`);
  const extraCards=new Map();
  for(const version of project.versions){
   const png=await renderCompactOpticalCard(project,version);
   extraCards.set(version.id,png.split(',')[1]);
  }
  const allExamDocx=await mergeDocxCopies(examDocx,order,extraCards);
  const allExamPdf=await mergePdfCopies(examPdf,order);
  zip.file('01_ATIVIDADES/Atividades_Turma_'+totalCopies+'.docx',allExamDocx);
  zip.file('01_ATIVIDADES/Atividades_Turma_'+totalCopies+'.pdf',allExamPdf);
  status('resultStatus','Gerando gabaritos na MESMA ordem das atividades...');
  const allKeys=await consolidatedAnswerKeys(project,project.versions,order,(count,max)=>status('resultStatus',`Gabaritos: ${count}/${max}...`));
  zip.file('02_GABARITOS/Gabaritos_Turma_'+totalCopies+'.docx',allKeys.docx);
  zip.file('02_GABARITOS/Gabaritos_Turma_'+totalCopies+'.pdf',allKeys.pdf);
  zip.file('ORDEM_PRIVADA_DA_IMPRESSAO.txt','Ordem exata das provas e gabaritos (uso interno do professor):\\n'+
   order.map((id,i)=>String(i+1).padStart(3,'0')+' - MODELO '+id).join('\\n')+'\\nDistribuição: '+distribution);
  project.printOrder=order.slice();
  project.printCopies=totalCopies;
  if(templateFile)zip.file('MODELO_RECEBIDO_PARA_REFERENCIA/'+templateFile.name,templateFile);
  zip.file('projeto_privado.json',JSON.stringify(project,null,2));
  zip.file('LEIA_PRIMEIRO.txt','PROVAQR - LOTE PARA IMPRESSAO\\n\\n01_ATIVIDADES: UM DOCX editavel e UM PDF contendo '+totalCopies+' atividades em ordem misturada.\\n02_GABARITOS: UM DOCX e UM PDF com a MESMA ordem de modelos e quantidade. Duas vias de gabarito por A4 horizontal.\\nA ordem da sequencia impressa esta em ORDEM_PRIVADA_DA_IMPRESSAO.txt, arquivo de controle docente.\\nNUNCA altere a ordem das folhas. O gabarito da posicao 1 corresponde a prova 1, e assim sucessivamente.\\nprojeto_privado.json: contem as respostas; nao publicar.\\n');
  zipReady=await zip.generateAsync({type:'blob',compression:'DEFLATE'});
  const name=`ProvaQR_${slug(project.title)||'avaliacao'}_${totalCopies}_atividades.zip`;
  const owner=await teacherAccount();
  let saved=owner?'pending':'local';
  try{registerProject(project,owner);lastSavedProject={owner,id:project.id};}
  catch(error){console.error(error);saved='backup';lastSavedProject=null;}
  saveBlob(zipReady,name);$('downloadAgain').disabled=false;
  $('projectSaveStatus').textContent=projectSaveStatus(saved);
  if(saved==='pending')void retryProjects();
  status('resultStatus',`Pronto: ${totalCopies} atividades e ${totalCopies} gabaritos, em dois arquivos únicos DOCX/PDF para cada tipo. Distribuição: ${distribution}. ZIP baixado. Sequência de impressão compartilhada entre provas e gabaritos.`, 'ok');
 }catch(error){console.error(error);status('resultStatus',error.message||'Falha ao processar.', 'error');}
 finally{button.disabled=false;}
}
$('process').addEventListener('click',process);
$('downloadAgain').addEventListener('click',()=>{if(zipReady)saveBlob(zipReady,'ProvaQR_avaliacoes.zip');});
$('examFile').addEventListener('change',()=>{status('importStatus',`Arquivo escolhido: ${$('examFile').files[0]?.name||'nenhum'}. Configure a atividade e clique em gerar.`);});
