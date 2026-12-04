/**
 * ProvaQR v6.9.2 — Preenche "EDUCADOR(A)" em um cabeçalho que é IMAGEM.
 * Não adiciona linhas ao documento e não altera os gabaritos.
 * Base visual: faixa de identificação do CEM Luiz Miranda de Oliveira.
 */
const verify=(ok,msg)=>{if(!ok)throw Error(msg);};
const normalized=s=>String(s||'').trim();
const asFile=(blob,original)=>new File([blob],original.name,{type:original.type||(/\.docx$/i.test(original.name)?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'application/pdf')});

function fontSize(ctx,teacher,available,h){
 let size=Math.max(10,Math.round(h*.15));
 while(size>8){
  ctx.font='600 '+size+'px Arial';
  if(ctx.measureText(teacher).width<=available)break;
  size--;
 }
 return size;
}
function paintBanner(image,teacher){
 const canvas=document.createElement('canvas');
 canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
 const ctx=canvas.getContext('2d');verify(ctx,'Não foi possível editar a imagem do cabeçalho.');
 ctx.drawImage(image,0,0,canvas.width,canvas.height);
 // Campo existente: "EDUCADOR (A): __________" está na segunda linha da faixa.
 // Coordenadas proporcionais preservam o alinhamento em resoluções diferentes.
 const x=canvas.width*.303,y=canvas.height*.690;
 const available=canvas.width*.325;
 const size=fontSize(ctx,teacher,available,canvas.height);
 ctx.font='600 '+size+'px Arial';
 ctx.textAlign='left';ctx.textBaseline='alphabetic';
 // Halo branco discreto impede que o traço original do campo atravesse letras.
 ctx.lineWidth=Math.max(1.5,size*.19);ctx.strokeStyle='#fff';
 ctx.strokeText(teacher,x,y,available);
 ctx.fillStyle='#181818';ctx.fillText(teacher,x,y,available);
 return canvas;
}
async function loadImage(blob){
 const url=URL.createObjectURL(blob);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
  return img;
 }finally{URL.revokeObjectURL(url);}
}
function findTargets(xml){
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 if(doc.querySelector('parsererror'))throw Error('Cabeçalho Word contém XML inválido.');
 const all=[...doc.getElementsByTagName('*')];
 const firstQuestion=all.find(el=>el.localName==='p' && /^(?:QUEST[AÃ]O\s*)?0?1\s*[.):-]/i.test(el.textContent||''));
 const refs=[];
 for(const element of all){
  if(element===firstQuestion)break;
  for(const attr of [...element.attributes||[]]){
   if((attr.localName==='embed'||(attr.localName==='id' && ['imagedata','image'].includes(element.localName))) && attr.namespaceURI==='http://schemas.openxmlformats.org/officeDocument/2006/relationships')refs.push(attr.value);
  }
 }
 return [...new Set(refs)];
}
function relationships(xml){
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 const result=new Map();
 for(const el of doc.getElementsByTagName('*')){
  if(el.localName==='Relationship'){
   const id=el.getAttribute('Id'),target=el.getAttribute('Target');
   if(id&&target)result.set(id,target);
  }
 }
 return result;
}
function normalizedPath(part,target){
 if(target.startsWith('/'))return target.replace(/^\//,'');
 const base=part.slice(0,part.lastIndexOf('/')+1);
 const stack=(base+target).split('/');
 const out=[];
 for(const item of stack){if(item==='..')out.pop();else if(item&&item!=='.')out.push(item);}
 return out.join('/');
}
async function paintWordBanner(file,teacher){
 verify(window.JSZip,'Biblioteca Word não carregada.');
 const zip=await JSZip.loadAsync(await file.arrayBuffer());
 verify(zip.file('word/document.xml'),'Arquivo DOCX inválido.');
 const parts=['word/document.xml',...Object.keys(zip.files).filter(p=>/^word\/header\d+\.xml$/i.test(p))];
 let modified=false;
 for(const part of parts){
  const xml=await zip.file(part).async('string');
  const relPart=part.replace(/^(.+)\/([^/]+)$/,'$1/_rels/$2.rels');
  const relText=await zip.file(relPart)?.async('string')||'';
  const targets=relationships(relText);
  for(const relId of findTargets(xml)){
   const target=targets.get(relId);
   if(!target)continue;
   const path=normalizedPath(part,target),record=zip.file(path);
   if(!record || !/\.(?:png|jpe?g)$/i.test(path))continue;
   const img=await loadImage(new Blob([await record.async('uint8array')],{type:/\.png$/i.test(path)?'image/png':'image/jpeg'}));
   // Logo e ilustrações normais não são alterados: apenas banner bem horizontal.
   if(img.naturalWidth<450||img.naturalWidth/img.naturalHeight<4.2||img.naturalWidth/img.naturalHeight>16)continue;
   const updated=paintBanner(img,teacher);
   const data=updated.toDataURL(/\.png$/i.test(path)?'image/png':'image/jpeg',.95);
   zip.file(path,data.split(',')[1],{base64:true});
   modified=true;break;
  }
  if(modified)break;
 }
 return modified?{file:asFile(await zip.generateAsync({type:'blob',compression:'DEFLATE'}),file),done:true}: {file,done:false};
}
async function paintPdfBanner(file,teacher){
 verify(window.PDFLib?.PDFDocument,'Biblioteca PDF-Lib não carregada.');
 const doc=await PDFLib.PDFDocument.load(await file.arrayBuffer());
 const page=doc.getPage(0);
 // Posição do campo preexistente da faixa escolar, proporcional ao A4.
 const patch=document.createElement('canvas');patch.width=720;patch.height=52;
 const ctx=patch.getContext('2d');
 ctx.font='600 32px Arial';ctx.textBaseline='alphabetic';ctx.fillStyle='#151515';
 ctx.fillText(teacher,8,39,690);
 const png=await doc.embedPng(patch.toDataURL('image/png'));
 const w=page.getWidth(),h=page.getHeight();
 page.drawImage(png,{x:w*.316,y:h*.913,width:w*.29,height:h*.032});
 return {file:asFile(new Blob([await doc.save()],{type:'application/pdf'}),file),done:true};
}
export async function prepareEducatorHeader(file,teacher){
 const who=normalized(teacher);
 if(!who)return {file,done:false};
 if(/\.docx$/i.test(file.name))return paintWordBanner(file,who);
 if(/\.pdf$/i.test(file.name))return paintPdfBanner(file,who);
 return {file,done:false};
}
