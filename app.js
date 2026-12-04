import{ALPHABET,makeId,generateVersions,parseQuestions,csvEscape,normalizeExamValue,calculateGrade,CARD_MARKERS,ANSWER_RECT}from './core.js?v=5.0';
import{waitForScripts,makePdf,makeDocx,makeBatch,downloadBlob}from './exporters.js?v=5.5';
import{makeGabaritosPdf}from './gabaritos.js?v=5.4';
import{normalizeAnswer,applyAnswerKey,countValidAnswers}from './gabarito-auto.js?v=5.5.1';
import{detectCardMarkers,readCardAnswers,mergeCardReadings,qrInsideCard,homography,projectPoint}from './scanner.js?v=5.3';
import{isCloudConfigured,initializeCloudClient,ensureGradeIds,newGradeId,mergeResults,getCloudRows,sendCloudRows}from './cloud-sync.js?v=5.2';
import{readProjects,registerProject,syncProjects,resolveProjectQr,projectSaveStatus}from './project-store.js?v=1';
const $=id=>document.getElementById(id);
const dataKey='pqr_project_v1',gradeKey='pqr_grades_v1';
let grades=JSON.parse(localStorage.getItem(gradeKey)||'[]');
const cloudDeletedKey='pqr_deleted_grades_v1',cloudOwnerKey='pqr_cloud_owner_v1';
let project=newDraft();
let draftOwner;
let deletedGrades=JSON.parse(localStorage.getItem(cloudDeletedKey)||'[]');
let cloudClient=null,cloudUser=null,cloudBusy=false,cloudRerun=false,cloudTimer=null;
// Preserve an incoming Supabase recovery callback until the auth client has read it.
// setTab() modifies location.hash and would otherwise erase the one-time token.
const incomingParams=new URLSearchParams(location.hash.startsWith('#')?location.hash.slice(1):'');
const cloudRecoveryHint=incomingParams.get('type')==='recovery'||new URLSearchParams(location.search).get('type')==='recovery';
const cloudAuthCallbackPending=cloudRecoveryHint||incomingParams.has('access_token')||new URLSearchParams(location.search).has('code');
let cloudRecoveryActive=false;
const cleanId=ensureGradeIds(grades);grades=cleanId.grades;
if(cleanId.changed)localStorage.setItem(gradeKey,JSON.stringify(grades));
let qrCamera={stream:null,active:false,frame:null,lastAttempt:0,detector:null,busy:false,lastSignature:'',stableCount:0,qrMatch:null,qrSeenAt:0,frameIndex:0,attempts:0,framesRead:0,libraryStatus:'',engineError:'',readings:[],lastReadAt:0};
let entry={version:null,answers:[],uncertain:[],statuses:[],source:null};
function fmtPoint(n){return Number(n).toLocaleString('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:2});}
function newDraft(){
  return {id:makeId(),title:'Avaliação integrada de Ciências — 9º ano',teacher:'Professor José Roberto Amorim — Biólogo',qCount:20,aCount:4,vCount:4,examValue:10,shuffleChoices:false,questions:[],versions:[]};
}
function readDraft(key){
  try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}
}
function persist(){
  const draft={...project};
  delete draft.versions;
  localStorage.setItem(dataKey+':'+(draftOwner||'local'),JSON.stringify(draft));
}
function restoreProjectLibrary(){
  const owner=cloudUser?.id||null;
  if(draftOwner!==owner){
    draftOwner=owner;
    project=readDraft(dataKey+':'+(owner||'local'))||newDraft();
    const legacy=localStorage.getItem(cloudOwnerKey);
    const previous=legacy===owner?readDraft(dataKey):null;
    if(previous){
      project=previous;
      try{
        // A avaliação anterior é mais antiga do que os novos lotes.
        registerProject(previous,owner,'1970-01-01T00:00:00.000Z');
        persist();
        localStorage.removeItem(dataKey);
      }catch(error){console.error(error);}
    }
  }
  project.versions=readProjects(owner).find(row=>row.project.id===project.id)?.project.versions||[];
  reflect();
  renderCorrectionProjects();
}
function registerForCorrection(value){
  try{registerProject(value,cloudRecoveryActive?null:cloudUser?.id||null);}
  catch(error){console.error(error);return 'backup';}
  renderCorrectionProjects();
  if(cloudUser&&!cloudRecoveryActive){void refreshProjectLibrary(true);return 'pending';}
  return 'local';
}
let projectSync=null,lastProjectSync=0;
async function refreshProjectLibrary(force=false){
  const owner=cloudUser?.id;
  if(!owner||!cloudClient||cloudRecoveryActive)return;
  if(navigator.onLine===false){
    $('projectCloudStatus').textContent='Sem internet. Usando as avaliações da conta salvas neste navegador.';
    return;
  }
  if(projectSync){
    if(projectSync.owner===owner){
      await projectSync.task;
      if(force)return refreshProjectLibrary(true);
      return;
    }
    await projectSync.task;
    if(cloudUser?.id!==owner)return;
  }
  if(!force&&Date.now()-lastProjectSync<15000)return;
  lastProjectSync=Date.now();
  const task=(async()=>{
    try{
      await syncProjects(cloudClient,owner);
      if(cloudUser?.id===owner){
        $('projectCloudStatus').textContent='Avaliações sincronizadas com a conta do professor.';
        renderCorrectionProjects();
      }
    }catch(error){
      console.error('Sincronização de avaliações',error);
      if(cloudUser?.id===owner)$('projectCloudStatus').textContent='A sincronização de avaliações está indisponível. As avaliações salvas neste navegador continuam acessíveis.';
    }
  })();
  projectSync={owner,task};
  await task;
  if(projectSync?.task===task)projectSync=null;
}
function renderCorrectionProjects(){
  const select=$('scanProject'),previous=select.value;
  const records=readProjects(cloudUser?.id);
  select.replaceChildren(...records.map(({project:item})=>new Option(item.title,item.id)));
  if(records.some(record=>record.project.id===previous))select.value=previous;
  renderCorrectionVersions();
}
function renderCorrectionVersions(){
  const selected=readProjects(cloudUser?.id).find(row=>row.project.id===$('scanProject').value)?.project;
  if(!entry.version&&selected)$('scanExamValue').value=normalizeExamValue(selected);
  $('scanVersion').replaceChildren(...(selected?.versions||[]).map(version=>new Option(`Modelo ${version.id}`,version.id)));
}
$('scanProject').addEventListener('change',renderCorrectionVersions);
window.addEventListener('storage',event=>{
  if(event.key?.startsWith('pqr_projects_v1:'))renderCorrectionProjects();
});
function persistGrades(){localStorage.setItem(gradeKey,JSON.stringify(grades))}
function persistDeleted(){localStorage.setItem(cloudDeletedKey,JSON.stringify(deletedGrades))}
function escapeHTML(s){return String(s||'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))}
function notify(msg){const toast=$('toast');toast.textContent=msg;toast.style.display='block';clearTimeout(notify.timer);notify.timer=setTimeout(()=>toast.style.display='none',5400)}
function handle(fn){return async e=>{try{await fn(e)}catch(err){console.error(err);notify('Erro: '+err.message)}}}
function setTab(t){document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x.dataset.tab===t));document.querySelectorAll('.panel').forEach(x=>x.classList.toggle('active',x.id===t));document.body.classList.toggle('correction-mode',t==='corrigir');if(t!=='corrigir'&&qrCamera.active)stopQrCamera();if(location.hash!=='#'+t)history.replaceState(null,'','#'+t);if(t==='resultados'&&cloudUser&&!cloudRecoveryActive)void syncCloudNow();}
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.tab)));
function syncSettings(){project.title=$('examTitle').value.trim()||'Avaliação sem título';project.teacher=$('teacher').value.trim();project.qCount=Number($('qCount').value);project.aCount=Number($('aCount').value);project.vCount=Number($('vCount').value);project.examValue=normalizeExamValue({examValue:$('examValue').value});project.shuffleChoices=$('shuffleChoices').checked;}
function reflect(){project.examValue=normalizeExamValue(project);$('examTitle').value=project.title||'';$('teacher').value=project.teacher||'';$('qCount').value=project.qCount||20;$('aCount').value=project.aCount||4;$('vCount').value=project.vCount||4;$('examValue').value=project.examValue;$('scanExamValue').value=project.examValue;$('shuffleChoices').checked=Boolean(project.shuffleChoices);renderQuestions();renderVersions();renderGrades();if(entry.version)updateGradePreview()}
for(const id of ['examTitle','teacher','qCount','aCount','vCount','shuffleChoices'])$(id).addEventListener('change',()=>{syncSettings();persist();if(id==='aCount')renderQuestions()});
function saveExamValue(){
  const field=$('examValue'),num=Number(field.value);
  if(!Number.isFinite(num)||num<=0||num>100){
    notify('Informe um valor maior que 0 e de até 100 pontos.');
    field.value=normalizeExamValue(project);
    return;
  }
  project.examValue=num;
  persist();
  const stored=readProjects(cloudUser?.id).find(row=>row.project.id===project.id)?.project;
  if(stored)registerForCorrection({...stored,examValue:num});
  if(entry.project?.id===project.id){
    entry.project.examValue=num;
    $('scanExamValue').value=num;
    updateGradePreview();
  }
}
$('examValue').addEventListener('change',saveExamValue);
$('scanExamValue').addEventListener('change',()=>{
  const stored=entry.project||readProjects(cloudUser?.id).find(row=>row.project.id===$('scanProject').value)?.project;
  if(!stored)return;
  const active={...stored};
  const num=Number($('scanExamValue').value);
  if(!Number.isFinite(num)||num<=0||num>100){
    $('scanExamValue').value=normalizeExamValue(active);
    notify('Informe um valor maior que 0 e de até 100 pontos.');
    return;
  }
  active.examValue=num;
  if(active.id===project.id){project.examValue=num;$('examValue').value=num;persist();}
  registerForCorrection(active);
  if(entry.version){entry.project=active;updateGradePreview();}
});
function renderQuestions(){
 const list=$('questionList');
 $('questionCount').textContent=`${project.questions.length} questões`;
 const valid=countValidAnswers(project.questions,project.aCount);
 const status=$('autoKeyStatus');
 if(status){
   status.textContent=project.questions.length
     ? `Gabarito: ${valid} de ${project.questions.length} respostas definidas. ${valid===project.questions.length?'✓ Pode gerar as versões sem marcar manualmente.':'Para completar automaticamente, selecione seu projeto privado (.json) no botão “Preencher respostas com gabarito privado”.'}`
     : 'Carregue o projeto privado de 20 questões para preencher as respostas automaticamente.';
   status.style.color=valid===project.questions.length&&valid>0?'#176b4a':'#885b17';
 }
 list.innerHTML='';
 for(let i=0;i<project.questions.length;i++){
   const q=project.questions[i];
   const answer=normalizeAnswer(q.answer,project.aCount);
   const elem=document.createElement('div');elem.className='question-editor';
   const label=answer>=0?`✓ Gabarito: ${ALPHABET[answer]} — já definido`:'⚠ Gabarito não identificado';
   elem.innerHTML=`<div class="qe-head"><strong>Questão ${i+1}</strong><button data-remove="${i}">Excluir</button></div><label>Enunciado<textarea data-edit="text" data-i="${i}" rows="2">${escapeHTML(q.text)}</textarea></label><div class="qe-alts">${Array.from({length:project.aCount},(_,j)=>`<label><span>${ALPHABET[j]})</span><input data-edit="option" data-i="${i}" data-j="${j}" value="${escapeHTML(q.options[j]||'')}" placeholder="Alternativa ${ALPHABET[j]}"/></label>`).join('')}</div><div class="qe-correct"><details ${answer<0?'open':''}><summary>${label} ${answer>=0?'(editar somente se necessário)':''}</summary><label>Alterar a resposta correta<select aria-label="Resposta correta da questão ${i+1}" data-edit="answer" data-i="${i}"><option value="" ${answer<0?'selected':''}>Selecione...</option>${Array.from({length:project.aCount},(_,j)=>`<option value="${j}" ${answer===j?'selected':''}>${ALPHABET[j]}</option>`).join('')}</select></label></details></div>`;
   list.append(elem);
 }
}
$('questionList').addEventListener('input',e=>{const el=e.target;if(!el.dataset.edit)return;const q=project.questions[Number(el.dataset.i)];if(el.dataset.edit==='text')q.text=el.value;else if(el.dataset.edit==='option'){if(q.options[Number(el.dataset.j)]!==el.value){q.options[Number(el.dataset.j)]=el.value;q.answer=-1;}}else q.answer=normalizeAnswer(el.value,project.aCount);persist();});
$('questionList').addEventListener('change',e=>{if(e.target.dataset.edit==='answer'){project.questions[+e.target.dataset.i].answer=normalizeAnswer(e.target.value,project.aCount);persist();renderQuestions();}else if(e.target.dataset.edit==='option'){renderQuestions();}});
$('questionList').addEventListener('click',e=>{const i=e.target.dataset.remove;if(i===undefined)return;if(confirm('Excluir esta questão do banco?')){project.questions.splice(+i,1);persist();renderQuestions()}});
$('addQuestion').addEventListener('click',()=>{syncSettings();project.questions.push({id:makeId(),text:'',options:Array(project.aCount).fill(''),answer:-1});persist();renderQuestions();document.querySelector('.question-editor:last-child textarea')?.focus();});
$('loadExample').addEventListener('click',handle(async()=>{if(project.questions.length&&!confirm('Substituir seu banco pelo exemplo fictício (6 questões)?'))return;const r=await fetch('./example.json');if(!r.ok)throw Error('Exemplo indisponível');const example=await r.json();project.questions=example.questions;project.title=example.title;project.teacher=example.teacher;project.qCount=example.qCount;project.aCount=example.aCount;project.vCount=example.vCount;project.versions=[];persist();reflect();notify('Exemplo importado. Não use o exemplo como prova real.');}));
function replaceQuestionBank(qs){
  if(!Array.isArray(qs)||!qs.length)throw Error('O arquivo não contém questões válidas.');
  if(project.questions.length&&!confirm(`Substituir as ${project.questions.length} questões atuais pelas ${qs.length} do arquivo?\n\nIsso descarta somente as questões e versões atuais, não as notas já corrigidas no Supabase.`))return false;
  // New assessment ID prevents old printed QR cards from being accidentally
  // corrected against a different bank with the same count.
  const previous=project.questions;
  // O DOCX/PDF não possui gabarito: NÃO assumir que a letra A é correta.
  const imported=qs.map(q=>({...q,answer:-1}));
  const auto=applyAnswerKey(imported,previous,project.aCount);
  project.id=makeId();
  project.questions=auto.questions;
  project.qCount=qs.length;
  project.versions=[];
  persist();reflect();resetQrEntry();
  notify(`${qs.length} questões importadas. ${auto.matched} respostas recuperadas automaticamente; ${auto.missing} ainda sem gabarito. Use o JSON privado para completar se necessário.`);
  return true;
}
$('parseText').addEventListener('click',()=>{syncSettings();const qs=parseQuestions($('pasteQuestions').value,project.aCount);if(!qs.length){notify('Não foram identificadas questões com alternativas. Use linhas “1. Texto”, “A) ...”, “B) ...”.');return;}replaceQuestionBank(qs)});
$('uploadQuestions').addEventListener('change',handle(async e=>{const file=e.target.files[0];if(!file)return;let text='';if(/\.txt$/i.test(file.name))text=await file.text();else if(/\.docx$/i.test(file.name)){if(!window.mammoth)throw Error('Leitor de DOCX não carregado');const a=await window.mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});text=a.value;}else if(/\.pdf$/i.test(file.name)){if(!window.pdfjsLib)throw Error('Leitor de PDF não carregado');window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';const d=await window.pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;for(let i=1;i<=d.numPages;i++){const page=await d.getPage(i),c=await page.getTextContent();const width=page.view[2]-page.view[0];const items=c.items.filter(x=>x.str?.trim()).map(x=>({s:x.str,x:x.transform[4],y:x.transform[5]}));const right=items.filter(x=>x.x>width*.53).length,left=items.filter(x=>x.x<width*.46).length;const groups=right>12&&left>12?[items.filter(x=>x.x<width*.52),items.filter(x=>x.x>=width*.52)]:[items];for(const group of groups){group.sort((a,b)=>Math.abs(a.y-b.y)>2?b.y-a.y:a.x-b.x);let previous=null;for(const item of group){if(previous!==null&&Math.abs(item.y-previous)>2)text+='\n';else if(previous!==null)text+=' ';text+=item.s;previous=item.y;}text+='\n';}}}const qs=parseQuestions(text,project.aCount);if(!qs.length){$('pasteQuestions').value=text;throw Error('Não encontrei alternativas A), B), C). O texto foi colocado na área de colagem para revisão.');}replaceQuestionBank(qs);e.target.value='';}));
$('generate').addEventListener('click',handle(async()=>{await cloudSessionReady;syncSettings();const missing=project.questions.filter(q=>normalizeAnswer(q.answer,project.aCount)<0).length;if(missing)throw Error(`Faltam ${missing} respostas corretas. Carregue o projeto privado (.json) para preenchê-las automaticamente; nunca assuma a letra A.`);if($('distribution').value==='individual'&&project.vCount<2)throw Error('Informe a quantidade de versões desejadas.');project={...project,id:makeId(),versions:generateVersions(project)};const saved=registerForCorrection(project);persist();renderVersions();setTab('versoes');notify(`Geradas ${project.versions.length} versões. ${projectSaveStatus(saved)}`)}));
function renderVersions(){const list=$('versionList');$('versionsCount').textContent=`${project.versions?.length||0} modelos`;list.innerHTML='';if(!project.versions?.length){list.classList.add('empty');list.textContent='Gere uma avaliação para visualizar suas versões.';return;}list.classList.remove('empty');for(const v of project.versions){const box=document.createElement('div');box.className='version-card';box.innerHTML=`<h3>Modelo ${escapeHTML(v.id)}</h3><small>${v.questions.length} questões · ${ALPHABET[project.aCount-1]} é a última alternativa</small><div class="tools"><button class="btn secondary" data-pdf="${v.id}">PDF 2 colunas</button><button class="btn secondary" data-docx="${v.id}">Word 2 colunas</button><button class="btn secondary" data-gabarito="${v.id}">Gabarito PDF</button></div>`;list.append(box);}}
$('versionList').addEventListener('click',handle(async e=>{const id=e.target.dataset.pdf||e.target.dataset.docx;if(!id)return;const v=project.versions.find(v=>v.id===id),kind=e.target.dataset.pdf?'pdf':'docx';if(!v)throw Error('Versão não encontrada');e.target.disabled=true;notify(`Preparando Modelo ${v.id}...`);try{const blob=kind==='pdf'?await makePdf(project,v):await makeDocx(project,v);downloadBlob(blob,`Prova_${v.id}.${kind}`)}finally{e.target.disabled=false}}));
$('allPdf').addEventListener('click',handle(async()=>{if(!project.versions?.length)throw Error('Gere as versões antes');notify('Criando PDFs em lote; não feche a página.');const zip=await makeBatch(project,'pdf',(n,total)=>{if(n%5===0||n===total)notify(`PDFs gerados: ${n}/${total}`)});downloadBlob(zip,'ProvaQR_PDFs.zip')}));
$('allGabaritos').addEventListener('click',handle(async()=>{
  if(!project.versions?.length)throw Error('Gere ou importe as versões antes.');
  notify('Preparando os gabaritos no modelo da escola, dois por folha A4 horizontal...');
  const blob=await makeGabaritosPdf(project,project.versions,(n,total)=>{
    if(n%10===0||n===total)notify(`Gabaritos preparados: ${n}/${total}`);
  });
  downloadBlob(blob,'ProvaQR_Gabaritos_2_por_A4_Paisagem.pdf');
}));
$('versionList').addEventListener('click',handle(async e=>{
  const id=e.target.dataset.gabarito;
  if(!id)return;
  const version=project.versions?.find(v=>v.id===id);
  if(!version)throw Error('Modelo não encontrado.');
  e.target.disabled=true;
  try{
    const pdf=await makeGabaritosPdf(project,[version]);
    downloadBlob(pdf,`Gabarito_Modelo_${version.id}_A4_Paisagem.pdf`);
  }finally{e.target.disabled=false;}
}));
$('allDocx').addEventListener('click',handle(async()=>{if(!project.versions?.length)throw Error('Gere as versões antes');notify('Criando documentos Word em lote...');const zip=await makeBatch(project,'docx',(n,total)=>{if(n%5===0||n===total)notify(`DOCX gerados: ${n}/${total}`)});downloadBlob(zip,'ProvaQR_Word.zip')}));
$('saveProject').addEventListener('click',()=>downloadBlob(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),'Projeto_Privado_ProvaQR.json'));
async function importProject(file){
  await cloudSessionReady;
  const raw=JSON.parse(await file.text());
  if(!raw?.id||!Array.isArray(raw.questions)||!Array.isArray(raw.versions))throw Error('Arquivo de projeto inválido');
  project=raw;
  project.examValue=normalizeExamValue(project);
  project.questions=project.questions.map(q=>({...q,answer:normalizeAnswer(q.answer,project.aCount)}));
  const saved=registerForCorrection(project);persist();reflect();resetQrEntry();
  const valid=countValidAnswers(project.questions,project.aCount);
  notify(`Projeto carregado: ${project.questions.length} questões, ${valid} respostas preenchidas automaticamente. Não é preciso marcá-las na tela Criar. ${projectSaveStatus(saved)||''}`);
}
for(const id of ['importProject','importPhoneProject','importCreateProject'])$(id).addEventListener('change',handle(async e=>{const file=e.target.files[0];if(file)await importProject(file);e.target.value=''}));
$('applyPrivateKey').addEventListener('change',handle(async e=>{
  const file=e.target.files[0];
  if(!file)return;
  try{
    const raw=JSON.parse(await file.text());
    if(!Array.isArray(raw.questions)||!raw.questions.length)throw Error('Este arquivo não contém as questões com gabarito. Escolha o Projeto_Privado_ProvaQR (.json).');
    if(!project.questions.length)throw Error('Importe primeiro as questões ou abra diretamente o projeto privado com 20 questões.');
    const result=applyAnswerKey(project.questions,raw.questions,project.aCount);
    if(result.matched===0)throw Error('Não encontrei correspondência segura entre as alternativas deste projeto e o gabarito privado. Abra o JSON completo ou confira se é a mesma avaliação.');
    // Preserve the previous key if no match rather than invent any answer.
    const merged=result.questions.map((q,i)=>q.answer<0?{...q,answer:normalizeAnswer(project.questions[i].answer,project.aCount)}:q);
    const before=countValidAnswers(project.questions,project.aCount);
    // Correct answers for existing versions are updated only by identical option sets.
    let synced=0,versionsUnmatched=0;
    for(const v of project.versions||[]){
      const ref=applyAnswerKey(v.questions,merged,project.aCount);
      for(let i=0;i<v.questions.length;i++){
        if(ref.questions[i].answer>=0){v.questions[i].answer=ref.questions[i].answer;synced++;}
        else versionsUnmatched++;
      }
    }
    project.questions=merged;
    registerForCorrection(project);persist();reflect();
    const after=countValidAnswers(project.questions,project.aCount);
    notify(`Gabarito aplicado automaticamente: ${after}/${project.questions.length} respostas definidas (${Math.max(0,after-before)} novas).${versionsUnmatched?' Confira versões com alternativas não reconhecidas.':''}`);
  }finally{e.target.value='';}
}));
// V4.1: leitura óptica no visor da câmera, sem fotografia manual nem gravação.
function qrMessage(text){$('qrStatus').textContent=text;}
function resetQrEntry(){
  entry={version:null,answers:[],uncertain:[],statuses:[],source:null};
  $('entryCard').hidden=true;
  $('studentName').value='';
  qrCamera.lastSignature='';qrCamera.stableCount=0;qrCamera.qrMatch=null;qrCamera.qrSeenAt=0;qrCamera.frameIndex=0;qrCamera.readings=[];qrCamera.lastReadAt=0;
  qrMessage('Posicione o quadro de respostas inteiro no visor, com QR e os quatro quadrados pretos visíveis.');
}
function stopQrCamera(){
  qrCamera.active=false;
  if(qrCamera.frame!==null){cancelAnimationFrame(qrCamera.frame);qrCamera.frame=null;}
  if(qrCamera.stream){for(const track of qrCamera.stream.getTracks())track.stop();qrCamera.stream=null;}
  const video=$('qrVideo');video.pause();video.srcObject=null;
  $('qrCameraBox').hidden=true;
  $('startQrCamera').hidden=false;
  qrCamera.busy=false;qrCamera.lastSignature='';qrCamera.stableCount=0;qrCamera.qrMatch=null;qrCamera.qrSeenAt=0;qrCamera.readings=[];qrCamera.lastReadAt=0;
}
async function makeDetector(){
  if(!('BarcodeDetector' in window))return null;
  try{
    if(typeof window.BarcodeDetector.getSupportedFormats==='function'){
      const formats=await window.BarcodeDetector.getSupportedFormats();
      if(!formats.includes('qr_code'))return null;
    }
    return new window.BarcodeDetector({formats:['qr_code']});
  }catch(e){console.warn('Leitor nativo de QR indisponível:',e);return null;}
}
// Tenta reconhecer o QR por dois métodos: detector nativo e jsQR.
async function decodeQrCanvas(canvas,detector){
  if(detector){try{
    const list=await detector.detect(canvas),found=list.find(x=>x.rawValue);
    if(found){const points=found.cornerPoints||[];
      const center=points.length?{x:points.reduce((sum,p)=>sum+p.x,0)/points.length,y:points.reduce((sum,p)=>sum+p.y,0)/points.length}:
        found.boundingBox?{x:found.boundingBox.x+found.boundingBox.width/2,y:found.boundingBox.y+found.boundingBox.height/2}:null;
      return {data:found.rawValue,center};
    }
  }catch(e){console.warn('Detector QR nativo indisponível:',e);}}
  if(!window.jsQR)return null;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  const data=context.getImageData(0,0,canvas.width,canvas.height);
  const found=window.jsQR(data.data,data.width,data.height,{inversionAttempts:'attemptBoth'});
  if(!found)return null;
  const loc=found.location;
  const pts=loc?[loc.topLeftCorner,loc.topRightCorner,loc.bottomRightCorner,loc.bottomLeftCorner].filter(Boolean):[];
  const center=pts.length?{x:pts.reduce((a,v)=>a+v.x,0)/pts.length,y:pts.reduce((a,v)=>a+v.y,0)/pts.length}:null;
  return {data:found.data,center};
}
// Com o cartão visível, recorta só a posição impressa do QR e amplia
// a imagem para leitura mais rápida, sem mudar o papel já impresso.
async function decodeQrFromCard(frame,foundMarkers,detector){
  if(!foundMarkers)return null;
  const map=homography(CARD_MARKERS,foundMarkers);
  const R=ANSWER_RECT;
  // Abranger inteiramente QR compacto e sua zona branca, inclusive borda inferior.
  const bounds=[
    {x:R.x+59,y:R.y+0},
    {x:R.x+276,y:R.y+0},
    {x:R.x+276,y:R.y+212},
    {x:R.x+59,y:R.y+212}
  ].map(p=>projectPoint(map,p.x,p.y));
  const minX=Math.max(0,Math.floor(Math.min(...bounds.map(p=>p.x))-12));
  const minY=Math.max(0,Math.floor(Math.min(...bounds.map(p=>p.y))-12));
  const maxX=Math.min(frame.width,Math.ceil(Math.max(...bounds.map(p=>p.x))+12));
  const maxY=Math.min(frame.height,Math.ceil(Math.max(...bounds.map(p=>p.y))+12));
  const width=maxX-minX,height=maxY-minY;
  if(width<32||height<32)return null;
  const crop=document.createElement('canvas');
  const magnification=Math.min(5,Math.max(1,520/Math.max(width,height)));
  crop.width=Math.max(80,Math.round(width*magnification));
  crop.height=Math.max(80,Math.round(height*magnification));
  crop.getContext('2d',{willReadFrequently:true}).drawImage(frame,minX,minY,width,height,0,0,crop.width,crop.height);
  const decoded=await decodeQrCanvas(crop,detector);
  if(!decoded)return null;
  return {...decoded,center:decoded.center?{
    x:minX+decoded.center.x*width/crop.width,
    y:minY+decoded.center.y*height/crop.height
  }:null};
}

async function matchQr(text){
  const owner=cloudUser?.id;
  let match=resolveProjectQr(text,readProjects(owner));
  if(!match&&owner){
    await refreshProjectLibrary();
    if(owner!==cloudUser?.id)return null;
    match=resolveProjectQr(text,readProjects(owner));
  }
  return match;
}
function selectVersion({project:assessment,version},fromQr,answers=null,uncertain=null,statuses=null){
  stopQrCamera();
  entry.version=version;
  entry.project={...assessment};
  $('scanExamValue').value=normalizeExamValue(assessment);
  entry.answers=answers||Array(version.questions.length).fill(null);
  entry.uncertain=uncertain||Array(version.questions.length).fill(false);
  entry.statuses=statuses||Array(version.questions.length).fill('manual');
  entry.source=answers?'camera':'manual';
  $('scanProject').value=assessment.id;
  renderCorrectionVersions();
  $('scanVersion').value=version.id;
  $('entryModelTitle').textContent=`Modelo ${version.id}`;
  $('entryExamTitle').textContent=assessment.title;
  $('entryCard').hidden=false;
  // Nome é opcional, pois o cartão não codifica a identidade do aluno.
  $('studentName').value='';
  $('studentName').placeholder=`Aluno ${String(grades.length+1).padStart(3,'0')} (ou digite o nome)`;
  renderEntryGrid();
  $('entryReview').open=!fromQr; // Leitura óptica válida: sem exigir escolha manual
  qrMessage(fromQr?`✓ Modelo ${version.id}: correção pronta. Respostas em branco ou múltiplas recebem zero; salve a nota.`:
    `Modelo ${version.id} escolhido manualmente. Utilize esta opção somente se a leitura óptica falhar.`);
  $('entryCard').scrollIntoView({behavior:'smooth',block:'start'});
}
// V4.2 — diagnóstico verdadeiro da câmera e fallback para Android.
function cameraErrorMessage(err,phase='capture'){
  const name=err?.name||'ErroDesconhecido';
  const details=err?.message?` (${err.message})`:'';
  switch(name){
    case 'NotAllowedError':case 'PermissionDeniedError':case 'SecurityError':
      return `Acesso negado [${name}]. No Android, autorize a câmera para o Chrome e para este endereço. Se estiver usando o atalho instalado, teste abrindo o site diretamente no Chrome.${details}`;
    case 'NotFoundError':case 'DevicesNotFoundError':
      return `Nenhuma câmera disponível [${name}]. Confira se o Android detecta a câmera e tente novamente.${details}`;
    case 'NotReadableError':case 'TrackStartError':
      return `A câmera está ocupada ou não pôde ser iniciada [${name}]. Feche outros apps que usam a câmera, volte ao Chrome e tente novamente.${details}`;
    case 'OverconstrainedError':case 'ConstraintNotSatisfiedError':
      return `A câmera não aceita a configuração solicitada [${name}]. Tente atualizar o Chrome.${details}`;
    case 'AbortError':
      return `A câmera interrompeu a inicialização [${name}]. Feche outros aplicativos de câmera e tente novamente.${details}`;
    case 'NotSupportedError':
      return `Reprodução da câmera indisponível neste navegador [${name}]. Abra no Chrome atualizado.${details}`;
    default:
      return `Falha ao ${phase==='play'?'mostrar a imagem da':'abrir a'} câmera [${name}]${details}. Abra diretamente no Chrome e tente novamente.`;
  }
}
async function openAndroidCamera(){
  // Evitar solicitar resolução fixa de 1920x1080 na abertura; Androids variam.
  try{
    return await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}});
  }catch(err){
    // Algumas câmeras frontais/exclusivas falham ao aplicar facingMode.
    if(['NotFoundError','OverconstrainedError','ConstraintNotSatisfiedError'].includes(err.name)){
      return navigator.mediaDevices.getUserMedia({audio:false,video:true});
    }
    throw err;
  }
}
async function startQrCamera(){
  if(qrCamera.active)return;
  if(!window.isSecureContext){qrMessage('A câmera exige conexão segura (HTTPS). Abra https://roberto-bio.github.io/Atividade_Cod/ diretamente no Chrome.');return;}
  if(!navigator.mediaDevices?.getUserMedia){qrMessage('Este navegador não disponibilizou acesso à câmera. Abra o endereço diretamente no Chrome atualizado, fora de navegadores internos.');return;}
  let stage='capture';
  try{
    const stream=await openAndroidCamera();
    qrCamera.stream=stream;
    const video=$('qrVideo');
    video.setAttribute('playsinline','');video.setAttribute('webkit-playsinline','');
    video.muted=true;video.autoplay=true;video.srcObject=stream;
    $('qrCameraBox').hidden=false;
    stage='play';
    await video.play();
    qrCamera.active=true;qrCamera.busy=false;qrCamera.lastAttempt=0;
    qrCamera.lastSignature='';qrCamera.stableCount=0;qrCamera.qrMatch=null;qrCamera.qrSeenAt=0;qrCamera.frameIndex=0;qrCamera.readings=[];qrCamera.lastReadAt=0;
    qrCamera.detector=await makeDetector();
    qrCamera.attempts=0;qrCamera.framesRead=0;qrCamera.engineError='';
    $('startQrCamera').hidden=true;
    $('qrReaderInfo').textContent=`Motor 4.6 · Câmera: ${video.videoWidth}×${video.videoHeight} · QR nativo: ${qrCamera.detector?'ativo':'indisponível'} · Biblioteca jsQR: ${typeof window.jsQR==='function'?'ativa':'NÃO carregou'}`;
    qrMessage(qrCamera.detector||typeof window.jsQR==='function'?'Câmera pronta. Aponte para o QR e mostre o quadro de respostas inteiro.':'A câmera abriu, mas nenhum decodificador QR está disponível. Abra o diagnóstico abaixo para verificar as bibliotecas.');
    qrCamera.frame=requestAnimationFrame(scanCameraFrame);
  }catch(err){
    console.error('ProvaQR câmera Android:',err);
    stopQrCamera();
    qrMessage(cameraErrorMessage(err,stage));
  }
}
async function scanCameraFrame(now){
  if(!qrCamera.active)return;
  if(qrCamera.busy||now-qrCamera.lastAttempt<400){qrCamera.frame=requestAnimationFrame(scanCameraFrame);return;}
  const video=$('qrVideo');
  if(video.readyState<2||!video.videoWidth){qrCamera.frame=requestAnimationFrame(scanCameraFrame);return;}
  qrCamera.busy=true;qrCamera.lastAttempt=now;qrCamera.frameIndex++;qrCamera.attempts++;
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1280/video.videoWidth);
  canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(video,0,0,canvas.width,canvas.height);
  try{
    // O QR pode ser lido próximo à câmera e, na sequência, o professor afasta
    // o mesmo cartão para mostrar as bolinhas; não exigimos o QR em cada frame.
    if(!qrCamera.detector&&typeof window.jsQR!=='function'){
      qrMessage('Leitor de QR indisponível: a biblioteca jsQR não carregou. Atualize a página com internet ativa.');
      return;
    }
    let markers=null;
    let qr=await decodeQrCanvas(canvas,qrCamera.detector);
    if(!qr&&(!qrCamera.qrMatch||qrCamera.frameIndex%3===0)){
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
      markers=detectCardMarkers(pixels);
      if(markers)qr=await decodeQrFromCard(canvas,markers,qrCamera.detector);
    }
    if(!qrCamera.active)return;
    qrCamera.framesRead++;
    if(qrCamera.framesRead%4===0){
      $('qrReaderInfo').textContent=`Motor 4.6 · Câmera ${canvas.width}×${canvas.height} · jsQR ${typeof window.jsQR==='function'?'OK':'AUSENTE'} · Nativo ${qrCamera.detector?'OK':'indisponível'} · Análises: ${qrCamera.framesRead} · QR: ${qrCamera.qrMatch?'identificado':'ainda não identificado'}`;
    }
    if(qr){
      await cloudSessionReady;
      if(!qrCamera.active)return;
      const previous=qrCamera.qrMatch;
      qrCamera.qrMatch=null;
      const match=await matchQr(qr.data);
      if(!qrCamera.active)return;
      if(!match||previous?.project.id!==match.project.id||previous?.version.id!==match.version.id){
        qrCamera.stableCount=0;qrCamera.lastSignature='';qrCamera.readings=[];
      }
      if(!match){
        qrMessage('Avaliação fora dos três projetos disponíveis. Confira a conta do professor ou restaure o JSON de backup.');
        return;
      }
      qrCamera.qrMatch=match;qrCamera.qrSeenAt=performance.now();
    }
    if(!qrCamera.qrMatch){
      qrMessage('Procurando QR Code. Aproxime o celular por um instante; depois mostre o quadro de respostas completo.');
      qrCamera.stableCount=0;
      return;
    }
    const {project:assessment,version}=qrCamera.qrMatch;
    // Expira a versão guardada depois de 30 segundos sem nenhuma nova leitura.
    // Assim evitamos usar uma prova anterior por engano.
    if(performance.now()-qrCamera.qrSeenAt>30000){
      qrCamera.qrMatch=null;qrCamera.stableCount=0;qrCamera.readings=[];
      qrMessage('Leitura expirou. Aponte novamente para o QR deste cartão.');
      return;
    }
    if(!markers){
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
      markers=detectCardMarkers(pixels);
    }
    if(!markers){
      // Não apagar boas leituras anteriores só porque um quadro ficou tremido.
      qrMessage(`✓ QR LIDO — Modelo ${version.id}. ${qrCamera.readings.length?`Quadro visto ${qrCamera.readings.length} vez(es). `:''}Mostre os 4 quadrados pretos no visor.`);
      return;
    }
    if(qr?.center&&!qrInsideCard(qr.center,markers)){
      qrMessage(`✓ Modelo ${version.id} identificado. Centralize o quadro completo, com os quatro marcadores visíveis.`);
      return;
    }
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    const result=readCardAnswers(pixels,markers,assessment.qCount,assessment.aCount);
    const currentTime=performance.now();
    // As leituras da mesma prova podem variar por foco, sombra e movimento.
    // Somamos as últimas quatro em uma janela curta e votamos por questão.
    qrCamera.readings=qrCamera.readings.filter(x=>currentTime-x.at<3200);
    qrCamera.readings.push({...result,at:currentTime});
    qrCamera.readings=qrCamera.readings.slice(-4);
    qrCamera.lastReadAt=currentTime;
    const merged=mergeCardReadings(qrCamera.readings,version.questions.length);
    qrMessage(`✓ Modelo ${version.id} · ${merged.marked} respostas únicas · ${merged.blankCount} em branco · ${merged.multipleCount} múltiplas${merged.uncertain?` · Ajuste o enquadramento (${merged.uncertain} leitura(s) incerta(s))`:''}`);
    // Somente falhas da câmera exigem nova leitura. Branco e duas marcas
    // são respostas INVÁLIDAS, contabilizadas automaticamente como erro.
    if(merged.frames>=2&&merged.uncertain===0){
      selectVersion(qrCamera.qrMatch,true,merged.answers,merged.scores.map(()=>false),merged.scores.map(s=>s.status));
      notify(`${merged.marked} respostas únicas, ${merged.blankCount} em branco e ${merged.multipleCount} com várias marcações. Nota calculada; salve.`);
      return;
    }
  }catch(e){
    qrCamera.qrMatch=null;qrCamera.stableCount=0;qrCamera.readings=[];
    qrMessage(`Diagnóstico da leitura: ${e.message}`);
  }finally{
    qrCamera.busy=false;
    if(qrCamera.active)qrCamera.frame=requestAnimationFrame(scanCameraFrame);
  }
}

async function testQrEngine(){
  const el=$('qrEngineResult');
  el.textContent='Testando os decodificadores QR sem usar a câmera...';
  const native=await makeDetector();
  const details=[`jsQR: ${typeof window.jsQR==='function'?'carregado':'NÃO carregou'}`,`BarcodeDetector (QR): ${native?'disponível':'indisponível'}`,`Projeto privado: ${readProjects(cloudUser?.id).length} avaliações`];
  if(typeof window.QRCode!=='function'){
    details.push('Gerador QR: não carregado');el.textContent=details.join(' · ');return;
  }
  const value='PQR1|'+project.id+'|'+(project.versions?.[0]?.id||'A')+'|'+project.qCount+'|'+project.aCount;
  try{
    const {qrDataUrl}=await import('./exporters.js?v=4.6');
    const src=await qrDataUrl(value);
    const im=new Image();im.src=src;await im.decode();
    const canvas=document.createElement('canvas');canvas.width=360;canvas.height=360;
    const c=canvas.getContext('2d',{willReadFrequently:true});c.fillStyle='#fff';c.fillRect(0,0,360,360);
    c.imageSmoothingEnabled=false;c.drawImage(im,40,40,280,280);
    const data=await decodeQrCanvas(canvas,native);
    details.push(`Autoteste QR: ${data?.data===value?'APROVADO':data?'DECODIFICOU TEXTO DIFERENTE':'FALHOU'}`);
    if(data&&data.data!==value)details.push(`Lido: ${data.data}`);
    details.push('Se o autoteste passar e a câmera não ler, precisamos investigar os quadros da câmera e a luz/autofoco, não o tamanho impresso.');
    el.textContent=details.join(' · ');
  }catch(e){details.push('Erro no autoteste: '+(e?.message||String(e)));el.textContent=details.join(' · ');}
}
$('testQrEngine').addEventListener('click',handle(testQrEngine));
$('startQrCamera').addEventListener('click',handle(startQrCamera));
$('stopQrCamera').addEventListener('click',stopQrCamera);
$('newQr').addEventListener('click',handle(async()=>{resetQrEntry();await startQrCamera();}));
$('selectVersionManual').addEventListener('click',()=>{
  const assessment=readProjects(cloudUser?.id).find(row=>row.project.id===$('scanProject').value)?.project;
  const version=assessment?.versions.find(v=>v.id===$('scanVersion').value);
  if(!version){notify('Escolha uma avaliação e um modelo disponíveis.');return;}
  selectVersion({project:assessment,version},false);
});
function renderEntryGrid(){
  const version=entry.version;if(!version)return;
  const grid=$('entryGrid');grid.innerHTML='';
  for(let i=0;i<version.questions.length;i++){
    const row=document.createElement('div');row.className='quick-row';row.dataset.index=String(i);
    const number=document.createElement('span');number.className='quick-row-number';number.textContent=`Questão ${String(i+1).padStart(2,'0')}`;
    const letters=document.createElement('div');letters.className='quick-letters';letters.style.setProperty('--choices',String(entry.project.aCount));
    for(let j=0;j<entry.project.aCount;j++){
      const b=document.createElement('button');b.type='button';b.className='quick-letter';b.dataset.q=String(i);b.dataset.a=String(j);b.textContent=ALPHABET[j];b.setAttribute('aria-label',`Questão ${i+1}: alternativa ${ALPHABET[j]}`);b.setAttribute('aria-pressed','false');letters.append(b);
    }
    const blank=document.createElement('button');blank.type='button';blank.className='quick-blank';blank.dataset.blank=String(i);blank.textContent='Confirmar em branco';blank.title='Use somente se o aluno deixou essa questão sem marcação';
    const invalidTag=document.createElement('span');invalidTag.className='invalid-result';invalidTag.setAttribute('aria-live','off');
    row.append(number,letters,blank,invalidTag);grid.append(row);
  }
  updateGradePreview();
}
function updateGradePreview(){
  const version=entry.version;if(!version)return;
  for(const b of $('entryGrid').querySelectorAll('[data-q][data-a]')){
    b.setAttribute('aria-pressed',String(entry.answers[Number(b.dataset.q)]===Number(b.dataset.a)));
  }
  for(const b of $('entryGrid').querySelectorAll('[data-blank]')){
    b.hidden=entry.source==='camera'||!(entry.uncertain[Number(b.dataset.blank)]&&entry.answers[Number(b.dataset.blank)]===null);
  }
  for(const r of $('entryGrid').querySelectorAll('.quick-row')){
    const i=Number(r.dataset.index),flag=Boolean(entry.uncertain[i]);
    const status=entry.statuses[i];
    r.classList.toggle('optical-uncertain',flag);
    r.classList.toggle('invalid-response',status==='blank'||status==='multiple');
    const tag=r.querySelector('.invalid-result');
    if(tag)tag.textContent=status==='multiple'?'Duas ou mais marcações · 0 ponto':status==='blank'?'Em branco · 0 ponto':'';
    r.title=flag?'Imagem pouco nítida; reenquadre o cartão.':'';
  }
  const marked=entry.answers.filter(a=>a!==null).length;
  const correct=entry.answers.filter((a,i)=>a!==null&&a===version.questions[i].answer).length;
  const maxValue=normalizeExamValue(entry.project),note=fmtPoint(calculateGrade(correct,version.questions.length,maxValue));
  $('entryCount').textContent=`${marked} / ${version.questions.length} marcadas`;
  const pending=entry.uncertain.filter(Boolean).length;
  const blanks=entry.statuses.filter(x=>x==='blank').length;
  const multiples=entry.statuses.filter(x=>x==='multiple').length;
  const invalidSummary=entry.source==='camera'?` · ${blanks} em branco · ${multiples} múltipla(s) (zero ponto)`:` · ${version.questions.length-marked} sem resposta`;
  $('liveResult').textContent=`${correct} acertos · ${pending?'Aguardando leitura nítida':'Nota'} ${note} / ${fmtPoint(maxValue)} pontos${invalidSummary}${pending?` · ${pending} pendência(s) da câmera`:''}`;
  $('saveGrade').disabled=pending>0||(marked===0&&entry.source==='manual');
}
$('entryGrid').addEventListener('click',e=>{
  const blank=e.target.closest('button[data-blank]');
  if(blank&&entry.version){const question=Number(blank.dataset.blank);entry.answers[question]=null;entry.uncertain[question]=false;entry.statuses[question]='blank';updateGradePreview();return;}
  const b=e.target.closest('button[data-q][data-a]');if(!b||!entry.version)return;
  const question=Number(b.dataset.q),alternative=Number(b.dataset.a);
  // Clicar na alternativa marcada novamente deixa a questão sem resposta.
  entry.answers[question]=entry.answers[question]===alternative?null:alternative;
  entry.uncertain[question]=false;entry.statuses[question]=entry.answers[question]===null?'blank':'single';
  updateGradePreview();
});
$('clearAnswers').addEventListener('click',()=>{if(!entry.version)return;entry.answers.fill(null);entry.uncertain.fill(false);entry.statuses.fill('blank');updateGradePreview();});
$('saveGrade').addEventListener('click',handle(async()=>{
  const version=entry.version;if(!version){notify('Primeiro leia o QR Code ou selecione um modelo.');return;}
  const name=$('studentName').value.trim()||`Aluno ${String(grades.length+1).padStart(3,'0')}`;
  if(entry.uncertain.some(Boolean)){notify('Confira as respostas destacadas antes de salvar.');return;}
  const responses=entry.answers.slice();
  const marked=responses.filter(x=>x!==null).length;
  if(!marked&&entry.source!=='camera'){notify('Marque ao menos uma resposta.');return;}
  if(entry.source!=='camera'&&marked<version.questions.length&&!confirm(`${version.questions.length-marked} questão(ões) estão sem resposta. Salvar mesmo assim?`))return;
  const correct=responses.filter((a,i)=>a!==null&&a===version.questions[i].answer).length;
  const maxValue=normalizeExamValue(entry.project);
  const obj={id:newGradeId(),examId:entry.project.id,title:entry.project.title,student:name,version:version.id,correct,total:version.questions.length,score:calculateGrade(correct,version.questions.length,maxValue),maxScore:maxValue,responses,invalidBlank:entry.statuses.filter(x=>x==='blank').length,invalidMultiple:entry.statuses.filter(x=>x==='multiple').length,date:new Date().toISOString()};
  grades.push(obj);persistGrades();renderGrades();
  if(cloudUser)void syncCloudNow();
  resetQrEntry();
  notify(`${name}: ${correct}/${version.questions.length} acertos, nota ${fmtPoint(obj.score)} / ${fmtPoint(obj.maxScore)}. Registro salvo.`);
  qrMessage(`✓ Nota salva para ${name}: ${obj.score.toFixed(1)}. Enquadre o próximo cartão de respostas.`);
  await startQrCamera();
}));
window.addEventListener('pagehide',stopQrCamera);
function renderGrades(){const tr=$('gradesTable');if(!grades.length){tr.innerHTML='<tr><td colspan="5">Sem correções registradas.</td></tr>';return;}tr.innerHTML=grades.map(g=>`<tr><td>${escapeHTML(g.student)}</td><td>${escapeHTML(g.version)}</td><td>${g.correct}/${g.total}</td><td>${fmtPoint(g.score)} / ${fmtPoint(g.maxScore??10)}</td><td>${new Date(g.date).toLocaleString('pt-BR')}</td></tr>`).join('')}
$('exportCSV').addEventListener('click',()=>{const hdr=['Avaliação','Aluno','Versão','Acertos','Total','Nota','Valor da prova','Data'],rows=grades.map(g=>[g.title,g.student,g.version,g.correct,g.total,fmtPoint(g.score),fmtPoint(g.maxScore??10),g.date]);const csv='\ufeff'+[hdr,...rows].map(r=>r.map(csvEscape).join(';')).join('\r\n');downloadBlob(new Blob([csv],{type:'text/csv;charset=utf-8'}),'Resultados_ProvaQR.csv')});
$('clearGrades').addEventListener('click',handle(async()=>{
  if(!grades.length)return;
  const onCloud=Boolean(cloudUser);
  if(onCloud){
    const success=await syncCloudNow();
    if(!success)throw Error('Não foi possível confirmar a nuvem. Confira a conexão e tente novamente antes de excluir notas.');
  }
  const text=onCloud?`Excluir definitivamente ${grades.length} notas deste aparelho E da nuvem? Elas também sumirão dos outros dispositivos quando sincronizarem. Exporte um CSV antes.`:`Excluir as ${grades.length} correções apenas deste aparelho? Exporte antes se necessário.`;
  if(!confirm(text))return;
  deletedGrades=[...new Set([...deletedGrades,...grades.map(g=>g.id)])];persistDeleted();
  grades=[];persistGrades();renderGrades();
  if(onCloud)await syncCloudNow();
  notify('Resultados excluídos.');
}));
// ---- Nuvem ProvaQR v5 (opcional) ----
function cloudStatus(message,state='neutral'){
  const el=$('cloudStatus');if(el)el.textContent=message;
  const flag=$('cloudBadge');if(flag){flag.textContent=state==='ok'?'Nuvem conectada':state==='error'?'Atenção':'Dados locais';flag.dataset.syncState=state;}
}
function cloudUi(){
  const configured=isCloudConfigured();
  $('cloudSetupInfo').hidden=configured;
  $('cloudLoginForm').hidden=!configured||Boolean(cloudUser)||cloudRecoveryActive;
  $('cloudRecoveryForm').hidden=!configured||!cloudRecoveryActive;
  $('cloudConnected').hidden=!configured||!cloudUser||cloudRecoveryActive;
  if(cloudUser)$('cloudUserEmail').textContent=cloudUser.email||'Professor conectado';
}
function cloudOwnerOk(id){
  const previous=localStorage.getItem(cloudOwnerKey);
  if(previous&&previous!==id){
    cloudStatus('Este aparelho tem registros associados a outra conta. Para evitar misturar notas, entre com a conta anterior.', 'error');
    return false;
  }
  localStorage.setItem(cloudOwnerKey,id);
  return true;
}
async function syncCloudNow(){
  if(!cloudClient||!cloudUser||cloudRecoveryActive)return false;
  if(cloudBusy){cloudRerun=true;return false;}
  if(!cloudOwnerOk(cloudUser.id))return false;
  if(navigator.onLine===false){cloudStatus('Sem conexão: as notas continuam salvas no aparelho e serão enviadas quando a internet voltar.','error');return false;}
  cloudBusy=true;
  $('cloudSyncNow').disabled=true;
  cloudStatus('Sincronizando resultados com a nuvem...');
  try{
    const rows=await getCloudRows(cloudClient);
    const merge=mergeResults(grades,rows,deletedGrades);
    grades=merge.grades;deletedGrades=merge.deletedIds;
    persistGrades();persistDeleted();renderGrades();
    if(merge.pending.length)await sendCloudRows(cloudClient,merge.pending,cloudUser.id);
    cloudStatus(`✓ ${grades.length} nota(s) sincronizada(s) — ${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}. Android e computador compartilham esta conta.`, 'ok');
    return true;
  }catch(err){
    console.error('Sincronização ProvaQR',err);
    cloudStatus(`Erro de sincronização: ${err.message||err}. Suas notas permanecem neste aparelho.`, 'error');
    return false;
  }finally{
    cloudBusy=false;$('cloudSyncNow').disabled=false;
    if(cloudRerun){cloudRerun=false;void syncCloudNow();}
  }
}
async function showCloudSession(){
  const {data,error}=await cloudClient.auth.getSession();
  if(error)throw error;
  cloudUser=data.session?.user||null;
  if(cloudRecoveryHint&&cloudUser)cloudRecoveryActive=true;
  cloudUi();
  restoreProjectLibrary();
  if(cloudRecoveryActive){
    cloudStatus('Link de recuperação reconhecido. Defina sua nova senha abaixo.');
    setTab('resultados');
  }else if(cloudUser){
    void refreshProjectLibrary(true);
    void syncCloudNow();
  }else{
    cloudStatus(cloudRecoveryHint?'O link de recuperação expirou ou não pôde ser validado. Solicite um novo e-mail.':'A nuvem está preparada. Entre com a mesma conta no Android e no computador para compartilhar as notas.',cloudRecoveryHint?'error':'neutral');
  }
}
$('cloudLogin').addEventListener('click',handle(async()=>{
  if(!cloudClient)throw Error('Configure o banco de dados antes de entrar.');
  const email=$('cloudEmail').value.trim(),password=$('cloudPassword').value;
  if(!email||!password)throw Error('Informe o e-mail e a senha do professor.');
  $('cloudLogin').disabled=true;
  try{
    const {data,error}=await cloudClient.auth.signInWithPassword({email,password});
    if(error)throw error;
    cloudUser=data.user;
    $('cloudPassword').value='';cloudUi();
    changeProjectAccount();
    if(cloudOwnerOk(cloudUser.id))await syncCloudNow();
  }finally{$('cloudLogin').disabled=false;}
}));
$('cloudSignup').addEventListener('click',handle(async()=>{
  if(!cloudClient)throw Error('Configure o banco de dados antes de criar uma conta.');
  const email=$('cloudEmail').value.trim(),password=$('cloudPassword').value;
  if(!email||password.length<8)throw Error('Informe seu e-mail e uma senha com pelo menos 8 caracteres.');
  const {data,error}=await cloudClient.auth.signUp({email,password});
  if(error)throw error;
  $('cloudPassword').value='';
  cloudUser=data.session?.user||null;
  cloudUi();
  changeProjectAccount();
  if(cloudUser)await syncCloudNow();
  else cloudStatus('Conta solicitada. Confira seu e-mail de confirmação; depois use Entrar.');
}));
$('cloudForgotPassword').addEventListener('click',handle(async()=>{
  if(!cloudClient)throw Error('Conexão com a nuvem indisponível.');
  const email=$('cloudEmail').value.trim();
  if(!email||!$('cloudEmail').checkValidity())throw Error('Informe um e-mail válido no campo E-mail do professor.');
  const btn=$('cloudForgotPassword');btn.disabled=true;
  try{
    // Exact app URL: authorized in Supabase Authentication > URL Configuration.
    const redirectTo=`${location.origin}${location.pathname}`;
    const {error}=await cloudClient.auth.resetPasswordForEmail(email,{redirectTo});
    if(error)throw error;
    cloudStatus('Se o e-mail estiver cadastrado, você receberá um link para definir uma nova senha. Confira sua caixa de entrada e spam.');
    notify('Solicitação enviada. Abra o e-mail de recuperação.');
  }finally{btn.disabled=false;}
}));
$('cloudSetPassword').addEventListener('click',handle(async()=>{
  if(!cloudClient||!cloudRecoveryActive)throw Error('Abra primeiro o link de recuperação recebido por e-mail.');
  const password=$('cloudNewPassword').value,confirmation=$('cloudConfirmPassword').value;
  if(password.length<8)throw Error('A nova senha precisa ter pelo menos 8 caracteres.');
  if(password!==confirmation)throw Error('As duas senhas digitadas não são iguais.');
  const btn=$('cloudSetPassword');btn.disabled=true;
  try{
    const {data,error}=await cloudClient.auth.updateUser({password});
    if(error)throw error;
    $('cloudNewPassword').value='';$('cloudConfirmPassword').value='';
    cloudRecoveryActive=false;
    cloudUser=data?.user||cloudUser;
    cloudUi();
    changeProjectAccount();
    cloudStatus('Senha alterada com sucesso! Você está conectado. Sincronize as notas deste aparelho.','ok');
    notify('Nova senha salva com sucesso.');
    if(cloudUser&&cloudOwnerOk(cloudUser.id))await syncCloudNow();
  }finally{btn.disabled=false;}
}));
$('cloudLogout').addEventListener('click',handle(async()=>{
  if(!cloudClient)return;
  const {error}=await cloudClient.auth.signOut();if(error)throw error;
  cloudUser=null;cloudUi();changeProjectAccount();cloudStatus('Conta desconectada. As notas locais foram preservadas.');
}));
$('cloudSyncNow').addEventListener('click',()=>{void syncCloudNow();void refreshProjectLibrary(true);});
function changeProjectAccount(){
  stopQrCamera();resetQrEntry();lastProjectSync=0;
  $('projectCloudStatus').textContent=cloudUser?'Consultando avaliações da conta…':'Usando as avaliações salvas neste navegador sem login.';
  restoreProjectLibrary();
  void refreshProjectLibrary(true);
}
async function startCloud(){
  if(!isCloudConfigured()){
    cloudUi();cloudStatus('Sincronização ainda não configurada. Suas notas continuam no aparelho; veja as instruções de configuração abaixo.');return;
  }
  try{
    cloudClient=initializeCloudClient();cloudUi();
    cloudClient.auth.onAuthStateChange((event,session)=>{
      if(event==='PASSWORD_RECOVERY'){
        cloudRecoveryActive=true;
        cloudUser=session?.user||cloudUser;
        cloudUi();
        cloudStatus('E-mail confirmado. Informe a nova senha no formulário abaixo.');
        // Delay tab switch until the auth library has consumed its recovery URL.
        queueMicrotask(()=>setTab('resultados'));
      }else if(event==='SIGNED_OUT'){
        cloudUser=null;
        cloudRecoveryActive=false;
        cloudUi();
        changeProjectAccount();
      }
    });
    await showCloudSession();
    window.addEventListener('online',()=>{void syncCloudNow();void refreshProjectLibrary(true);});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){void syncCloudNow();void refreshProjectLibrary(true);}});
    cloudTimer=setInterval(()=>{if(cloudUser&&!document.hidden){void syncCloudNow();void refreshProjectLibrary();}},45000);
  }catch(err){console.error(err);cloudStatus(`A nuvem não iniciou: ${err.message}`,'error');}
}
restoreProjectLibrary();
const cloudSessionReady=startCloud();

const desiredTab=location.hash.slice(1);
// Do not rewrite the fragment before Supabase has exchanged the recovery token.
if(!cloudAuthCallbackPending){
  if(['criar','versoes','corrigir','resultados'].includes(desiredTab))setTab(desiredTab);
  else if(matchMedia('(max-width:600px)').matches&&project.versions?.length)setTab('corrigir');
}
if(!project.questions.length)notify('Para começar, clique em “Carregar demonstração (6 questões)” ou importe sua atividade.');
