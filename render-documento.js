/**
 * ProvaQR v6.4 - renderizacao consistente de DOCX em paginas canvas.
 * Preserva o aspecto do Word na exportacao PDF e nos gabaritos fixos.
 */
function assert(ok,msg){if(!ok)throw Error(msg);}
export async function renderDocxPages(blob,expectedFirstQuestion=''){
 assert(window.docx?.renderAsync,'A biblioteca de visualização DOCX não carregou. Recarregue a página com conexão ativa.');
 assert(window.html2canvas,'A biblioteca de impressão não carregou. Recarregue a página.');
 const host=document.createElement('div');
 host.className='pqr-render-host';
 host.style.cssText='position:fixed;left:0;top:0;z-index:-2147483647;pointer-events:none;background:white;width:1250px;min-height:100px;opacity:1;';
 document.body.append(host);
 try{
  await window.docx.renderAsync(await blob.arrayBuffer(),host,host,{
   inWrapper:false,breakPages:true,renderHeaders:true,renderFooters:true,
   ignoreLastRenderedPageBreak:true,ignoreFonts:false
  });
  if(document.fonts?.ready)await document.fonts.ready;
  const imgs=[...host.querySelectorAll('img')];
  await Promise.all(imgs.map(im=>im.complete?Promise.resolve():new Promise(r=>{im.onload=r;im.onerror=r;})));
  const pages=[...host.querySelectorAll('section.docx')];
  assert(pages.length,'Não foi possível identificar as páginas renderizadas do Word.');
  if(expectedFirstQuestion){
   const normalise=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
   const expected=normalise(expectedFirstQuestion).slice(0,24);
   const page1=normalise(pages[0].textContent);
   assert(expected.length<8||page1.includes(expected),
    'A primeira página contém apenas o cabeçalho: exportação bloqueada. O arquivo precisa ser corrigido antes da impressão.');
  }
  const out=[];
  for(const page of pages){
   assert(page.offsetWidth>250&&page.offsetHeight>250,'A página Word não possui dimensões válidas.');
   // docx-preview não calcula todas as quebras automáticas de página do Word.
   // Impedir corte de questões: melhor orientar conversão pelo Word do que gerar PDF incompleto.
   assert(page.scrollHeight<=page.clientHeight+15,
    'O conteúdo ultrapassou a página ao converter o Word para PDF. Abra a prova DOCX no Word e exporte para PDF para preservar todas as questões.');
   const canvas=await window.html2canvas(page,{
    backgroundColor:'#ffffff',scale:2,logging:false,useCORS:true,
    scrollX:0,scrollY:0,windowWidth:Math.max(1500,document.documentElement.clientWidth)
   });
   assert(canvas.width>500&&canvas.height>500,'Uma página do Word ficou vazia na renderização.');
   out.push(canvas);
  }
  return out;
 }finally{host.remove();}
}
export async function docxAsPdf(wordBlob,expectedFirstQuestion=''){
 const pages=await renderDocxPages(wordBlob,expectedFirstQuestion);
 const Pdf=window.jspdf?.jsPDF;assert(Pdf,'Biblioteca PDF indisponível.');
 const first=pages[0],landscape=first.width>first.height;
 const pdf=new Pdf({unit:'mm',format:'a4',orientation:landscape?'landscape':'portrait',compress:true});
 for(let i=0;i<pages.length;i++){
  const c=pages[i],wide=c.width>c.height;
  if(i)pdf.addPage('a4',wide?'landscape':'portrait');
  const pw=wide?297:210,ph=wide?210:297;
  // O PDF reproduz cada página DOCX, inclusive cabeçalho e figuras.
  pdf.addImage(c.toDataURL('image/png'),'PNG',0,0,pw,ph,undefined,'FAST');
 }
 return pdf.output('blob');
}


/** Captura somente o cabeçalho da atividade enviada para o PDF de contingência. */
export async function captureOriginalHeader(file,teacher='') {
 if(/\.pdf$/i.test(file.name)){
  assert(window.pdfjsLib,'Biblioteca PDF não carregada.');
  pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
  const page=await pdf.getPage(1),viewport=page.getViewport({scale:2.4});
  const items=(await page.getTextContent()).items;
  const h=page.view[3]-page.view[1];
  let y=Infinity;
  for(const it of items){
   if(/^(?:(?:QUEST[AÃ]O)\s*)?0?1\s*[.):\-](?:\s|$)/i.test(String(it.str||'').trim())){
    const yy=h-(it.transform?.[5]||0);
    if(yy>h*.07&&yy<y)y=yy;
   }
  }
  const cut=Math.min(h*.32,Number.isFinite(y)?Math.max(h*.11,y-9):h*.21);
  const full=document.createElement('canvas');
  full.width=Math.round(viewport.width);full.height=Math.round(viewport.height);
  await page.render({canvasContext:full.getContext('2d'),viewport}).promise;
  const output=document.createElement('canvas');output.width=full.width;output.height=Math.max(40,Math.round(cut*2.4));
  output.getContext('2d').drawImage(full,0,0,output.width,output.height,0,0,output.width,output.height);
  // Preenche o rótulo EDUCADOR(A) que já existe, mantendo a mesma linha e posição.
  const who=String(teacher||'').trim();
  if(who){
   const label=items.find(it=>/EDUCADOR\s*\(\s*A\s*\)\s*:?/i.test(String(it.str||'')));
   if(label){
    const scale=2.4,ctx=output.getContext('2d'),x=(label.transform[4]+(label.width||75)+4)*scale;
    const baseline=(h-label.transform[5])*scale;
    const available=output.width-x-20;
    if(baseline<output.height && available>100){
     ctx.fillStyle='#ffffff';ctx.fillRect(x,baseline-24,available,28);
     ctx.font='20px Arial';ctx.fillStyle='#171717';ctx.textAlign='left';
     ctx.fillText(who,x,baseline-3,available);
    }
   }
  }
  return {data:output.toDataURL('image/png'),ratio:output.height/output.width};
 }
 if(/\.docx$/i.test(file.name)){
  assert(window.docx?.renderAsync,'Visualizador DOCX indisponível.');
  assert(window.html2canvas,'Biblioteca de renderização indisponível.');
  const host=document.createElement('div');
  host.style.cssText='position:fixed;left:0;top:0;z-index:-2147483647;background:white;pointer-events:none;width:1200px;';
  document.body.append(host);
  try{
   await window.docx.renderAsync(await file.arrayBuffer(),host,host,{inWrapper:false,breakPages:true,renderHeaders:true,renderFooters:true});
   const page=host.querySelector('section.docx');
   assert(page,'Não foi possível interpretar o cabeçalho da atividade Word.');
   if(document.fonts?.ready)await document.fonts.ready;
   // Apenas a visualização: substitui o espaço vazio ao lado de EDUCADOR(A)
   // no cabeçalho renderizado do arquivo original, sem criar uma linha nova.
   const who=String(teacher||'').trim();
   if(who){
    const all=[...page.querySelectorAll('span,p,td,div')];
    const matches=all.filter(el=>/EDUCADOR\s*\(\s*A\s*\)\s*:?/i.test(el.textContent||''));
    matches.sort((a,b)=>(a.textContent||'').length-(b.textContent||'').length);
    const target=matches.find(el=>(el.textContent||'').length<180);
    if(target){
     const before=target.textContent||'';
     target.textContent=before.replace(/(EDUCADOR\s*\(\s*A\s*\)\s*:?)\s*_{0,80}/i,
       (_match,label)=>label+' '+who+' ');
    }
   }
   const candidates=[...page.querySelectorAll('p,td')].filter(n=>/^(?:(?:QUEST[AÃ]O)\s*)?0?1\s*[.):\-]\s*\S/i.test(n.textContent?.trim()||''));
   const rect=page.getBoundingClientRect();
   const y=candidates.length?Math.min(...candidates.map(n=>n.getBoundingClientRect().top-rect.top)):rect.height*.20;
   const cut=Math.max(rect.height*.10,Math.min(rect.height*.32,y-8));
   const full=await window.html2canvas(page,{backgroundColor:'#fff',scale:2,logging:false,useCORS:true});
   const output=document.createElement('canvas');output.width=full.width;output.height=Math.max(70,Math.round(full.height*(cut/rect.height)));
   output.getContext('2d').drawImage(full,0,0,output.width,output.height,0,0,output.width,output.height);
   return {data:output.toDataURL('image/png'),ratio:output.height/output.width};
  }finally{host.remove();}
 }
 throw Error('Envie atividade em DOCX ou PDF.');
}
