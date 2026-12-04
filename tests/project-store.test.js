import assert from 'node:assert/strict';
import {beforeEach,test} from 'node:test';
import {readProjects,registerProject,resolveProjectQr,syncProjects} from '../project-store.js';

const storage=new Map();
globalThis.localStorage={
  getItem:key=>storage.get(key)??null,
  setItem:(key,value)=>storage.set(key,value)
};
beforeEach(()=>storage.clear());

function assessment(id,answer=0,qCount=2,aCount=4){
  return {id,title:'Avaliação '+id,qCount,aCount,versions:[
    {id:'A',questions:Array.from({length:qCount},()=>({answer}))},
    {id:'B',questions:Array.from({length:qCount},()=>({answer:(answer+1)%aCount}))}
  ]};
}
const date=day=>`2026-12-0${day}T10:00:00.000Z`;
function client(reply){
  return {rpc:(name,args)=>{
    assert.equal(name,'provaqr_sync_projects');
    return {abortSignal:()=>reply(args)};
  }};
}

test('keeps three generated projects and selects the exam and model encoded by an existing QR',()=>{
  storage.set('pqr_grades_v1','[{"score":8}]');
  for(let day=1;day<=4;day++)registerProject(assessment('p'+day,day%4),null,date(day));
  const records=readProjects();
  assert.deepEqual(records.map(row=>row.project.id),['p4','p3','p2']);
  assert.equal(resolveProjectQr('PQR1|p1|A|2|4',records),null);
  const match=resolveProjectQr('PQR1|p2|B|2|4',records);
  assert.equal(match.project.title,'Avaliação p2');
  assert.equal(match.version.questions[0].answer,3);
  assert.throws(()=>resolveProjectQr('PQR1|p2|A|3|4',records),/estrutura/);
  assert.throws(()=>resolveProjectQr('PQR1|p2|C|2|4',records),/Modelo C/);
  assert.equal(storage.get('pqr_grades_v1'),'[{"score":8}]');
  assert.deepEqual(readProjects('teacher'),[]);
});

test('keeps account data private and retains pending work after an offline or RLS error',async()=>{
  registerProject(assessment('local'),null,date(1));
  registerProject(assessment('mine'),'teacher',date(2));
  registerProject(assessment('theirs'),'other',date(3));
  await assert.rejects(syncProjects(client(async args=>{
    assert.equal(args.expected_owner,'teacher');
    assert.deepEqual(args.incoming.map(row=>row.project.id),['mine']);
    return {error:new Error('Access denied')};
  }),'teacher'),/Access denied/);
  assert.equal(readProjects('teacher')[0].pending,true);
  assert.equal(readProjects('other')[0].project.id,'theirs');
  assert.equal(readProjects()[0].project.id,'local');
});

test('round-trips projects to a new device and never reuploads an evicted cache entry',async()=>{
  const remote=client(async ({incoming})=>{
    assert.equal(incoming.length,0);
    return {data:[{project:assessment('new'),created_at:date(4)}]};
  });
  await syncProjects(remote,'teacher');
  assert.equal(resolveProjectQr('PQR1|new|A|2|4',readProjects('teacher')).project.id,'new');
  await syncProjects(client(async ({incoming})=>{
    assert.equal(incoming.length,0);
    return {data:[]};
  }),'teacher');
  assert.deepEqual(readProjects('teacher'),[]);
});

test('retains a project created while the server response is in flight',async()=>{
  registerProject(assessment('sent'),'teacher',date(2));
  await syncProjects(client(async ({incoming})=>{
    registerProject(assessment('pending'),'teacher',date(3));
    return {data:incoming};
  }),'teacher');
  assert.deepEqual(readProjects('teacher').map(row=>[row.project.id,Boolean(row.pending)]),[
    ['pending',true],['sent',false]
  ]);
});
