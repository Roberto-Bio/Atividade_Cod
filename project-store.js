import {parsePayload} from './core.js?v=5.0';

const keyPrefix='pqr_projects_v1:';
const limit=3;

function latest(records){
  return [...new Map(records.map(record=>[record.project.id,record])).values()]
    .sort((a,b)=>b.created_at.localeCompare(a.created_at)||(a.project.id<b.project.id?1:a.project.id>b.project.id?-1:0))
    .slice(0,limit);
}

export function readProjects(owner=null){
  try{
    return JSON.parse(localStorage.getItem(keyPrefix+(owner||'local'))||'[]');
  }catch{return [];}
}

function writeProjects(owner,records){
  localStorage.setItem(keyPrefix+(owner||'local'),JSON.stringify(records));
}

export function registerProject(project,owner=null,createdAt=new Date().toISOString()){
  if(!project.versions?.length)return;
  const records=readProjects(owner);
  writeProjects(owner,latest([...records,{
    project,created_at:records.find(row=>row.project.id===project.id)?.created_at||createdAt,
    pending:Boolean(owner)
  }]));
}

export function syncProjects(client,owner){
  const sync=()=>syncAccountProjects(client,owner);
  return globalThis.navigator?.locks
    ? navigator.locks.request(keyPrefix+owner,{signal:AbortSignal.timeout(8000)},sync)
    : sync();
}

async function syncAccountProjects(client,owner){
  const pending=readProjects(owner).filter(record=>record.pending);
  const {data,error}=await client.rpc('provaqr_sync_projects',{
    expected_owner:owner,
    incoming:pending.map(({project,created_at})=>({project,created_at}))
  }).abortSignal(AbortSignal.timeout(8000));
  if(error)throw error;
  if(!Array.isArray(data))throw Error('Resposta inválida do armazenamento de avaliações.');
  const sent=new Map(pending.map(record=>[record.project.id,JSON.stringify(record)]));
  const addedWhileSyncing=readProjects(owner).filter(record=>
    record.pending&&sent.get(record.project.id)!==JSON.stringify(record));
  const remote=data.map(record=>({...record,created_at:new Date(record.created_at).toISOString()}));
  const records=latest([...remote,...addedWhileSyncing]);
  writeProjects(owner,records);
  return records;
}

export function resolveProjectQr(text,records){
  const qr=parsePayload(text);
  if(!qr)throw Error('QR não pertence ao ProvaQR.');
  const project=records.find(record=>record.project.id===qr.examId)?.project;
  if(!project)return null;
  const version=project.versions.find(item=>item.id===qr.version);
  if(!version)throw Error(`Modelo ${qr.version} não encontrado nesta avaliação.`);
  if(qr.qCount!==Number(project.qCount)||qr.qCount!==version.questions.length||qr.aCount!==Number(project.aCount)){
    throw Error('O QR não corresponde à estrutura desta avaliação.');
  }
  return {project,version};
}

export function projectSaveStatus(scope){
  return {
    cloud:'Avaliação registrada na conta do professor.',
    pending:'Avaliação salva neste navegador. O envio para a conta será tentado novamente.',
    local:'Avaliação salva neste navegador. Para usar a nuvem em novas gerações, entre na conta do professor antes de gerar.',
    backup:'O navegador não conseguiu registrar a avaliação. Use o JSON do ZIP para restaurar o backup.'
  }[scope];
}
