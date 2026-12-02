// ProvaQR v5 — sincronização privada de notas por usuário autenticado.
import {CLOUD_SETTINGS} from './cloud-config.js?v=5.0';

export const CLOUD_TABLE = 'provaqr_results';
export function isCloudConfigured(settings=CLOUD_SETTINGS){
  try {
    const u=new URL(String(settings.url||''));
    const key=String(settings.publishableKey||'');
    return u.protocol==='https:'&&key.length>24&&!key.includes('COLE_AQUI')&&key!=='undefined';
  }catch{return false;}
}
export function newGradeId(){
  return 'g_'+(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():`${Date.now().toString(36)}_${Math.random().toString(36).slice(2,14)}`);
}
export function ensureGradeIds(grades){
  let dirty=false;
  const normalized=grades.map(g=>{
    if(g?.id&&typeof g.id==='string')return g;
    dirty=true;
    return {...g,id:newGradeId()};
  });
  return {grades:normalized,changed:dirty};
}
export function mergeResults(localGrades,remoteRows,localDeleted=[]){
  const remoteById=new Map();
  const deleted=new Set(localDeleted);
  for(const r of remoteRows){
    if(!r||typeof r.id!=='string')continue;
    remoteById.set(r.id,r);
    if(r.deleted)deleted.add(r.id);
  }
  const merged=new Map();
  for(const r of remoteRows){
    if(!r||r.deleted||deleted.has(r.id)||!r.payload||typeof r.payload!=='object')continue;
    merged.set(r.id,{...r.payload,id:r.id});
  }
  for(const g of localGrades){
    if(!g?.id||deleted.has(g.id))continue;
    // Preserva a versão já confirmada na nuvem quando o identificador coincide.
    if(!merged.has(g.id))merged.set(g.id,g);
  }
  const pending=[];
  for(const g of merged.values()){
    if(!remoteById.has(g.id))pending.push({id:g.id,payload:g,deleted:false});
  }
  for(const id of deleted){
    const remote=remoteById.get(id);
    if(!remote?.deleted)pending.push({id,payload:{},deleted:true});
  }
  const grades=[...merged.values()].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')));
  return {grades,deletedIds:[...deleted],pending};
}
export async function getCloudRows(client){
  let offset=0;
  const out=[];
  while(true){
    const {data,error}=await client.from(CLOUD_TABLE).select('id,payload,deleted').order('id',{ascending:true}).range(offset,offset+499);
    if(error)throw error;
    const batch=data||[];
    out.push(...batch);
    if(batch.length<500)break;
    offset+=500;
  }
  return out;
}
export async function sendCloudRows(client,items,userId){
  for(let offset=0;offset<items.length;offset+=100){
    const block=items.slice(offset,offset+100).map(r=>({...r,user_id:userId}));
    const {error}=await client.from(CLOUD_TABLE).upsert(block,{onConflict:'id'});
    if(error)throw error;
  }
}
export function initializeCloudClient(){
  if(!isCloudConfigured())return null;
  const factory=typeof window!=='undefined'?window.supabase?.createClient:null;
  if(typeof factory!=='function')throw Error('A biblioteca de sincronização não carregou. Verifique a internet e atualize a página.');
  return factory(CLOUD_SETTINGS.url.replace(/\/$/,''),CLOUD_SETTINGS.publishableKey,{
    auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}
  });
}
