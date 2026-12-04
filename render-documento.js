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
