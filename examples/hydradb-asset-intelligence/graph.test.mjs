import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {makeGraph,report} from './application.mjs';
import {HydraClient,indexAndVerify} from './graph.mjs';
const fixture=JSON.parse(await readFile(new URL('./fixture.json',import.meta.url),'utf8'));
const seed=fixture.seed;
test('deterministic snapshot and safe exact identities',()=>{
 const a=makeGraph(fixture), b=makeGraph({...fixture,records:[...fixture.records].reverse(),links:[...fixture.links].reverse()});
 assert.equal(a.snapshot,b.snapshot); assert.deepEqual([...a.owners],[...b.owners]); assert.ok([...a.owners.values()].every(v=>Number.isSafeInteger(v.id)));
});
test('scope changes identities',()=>{const a=makeGraph(fixture),b=makeGraph({...fixture,scope:'other'});assert.notEqual(a.owners.get(seed).id,b.owners.get(seed).id);});
test('duplicate links deduplicated and missing references reported',()=>{const a=makeGraph({...fixture,links:[...fixture.links,fixture.links[0],{...fixture.links[0],to:'Missing:x'}]});assert.equal(a.edges.length,fixture.links.length);assert.equal(a.missing.length,1);});
test('invalid keys and relationship types fail closed',()=>{assert.throws(()=>makeGraph({...fixture,scope:'bad/scope'}));assert.throws(()=>makeGraph({...fixture,links:[{...fixture.links[0],type:'BAD'}]}));});
test('report matches fixture expected result',()=>{const r=report(makeGraph(fixture),seed);assert.deepEqual(r[fixture.expectedField].map(x=>x.key??x.asset),fixture.expected);});
test('client refuses insecure remote origin',()=>{assert.throws(()=>new HydraClient({HYDRADB_URL:'http://example.com'}));});
test('foreign vertex prevents all writes',async()=>{let calls=0;await assert.rejects(indexAndVerify(makeGraph(fixture),{query:async()=>{calls++;return {columns:['id','owner'],rows:[[{type:'vertex_id',value:1},{type:'string',value:'foreign'}]]};}}),/Foreign/);assert.equal(calls,1);});
test('scripted transport verifies real query result handling and replay',async()=>{
 const g=makeGraph(fixture), nodes=new Map(), edges=new Map();
 const cell=(type,value)=>({type,value});
 const p=(columns,rows)=>({columns,rows});
 const client={query:async(q,v)=>{
  if(q.includes('MERGE')){for(const r of v.rows)nodes.set(r.id,r.owner);return p([],[]);}
  if(q.includes('CREATE')){const t=q.match(/\[:([A-Z_]+)\]/)[1];for(const r of v.rows)edges.set(`${r.src}/${t}/${r.dst}`,{...r,t});return p([],[]);}
  if(q.includes('n.owner'))return p(['id','owner'],nodes.has(v.id)?[[cell('vertex_id',v.id),cell('string',nodes.get(v.id))]]:[]);
  const t=q.match(/\[:([A-Z_]+)\]/)[1];return p(['id','owner'],[...edges.values()].filter(e=>e.src===v.id&&e.t===t).map(e=>[cell('vertex_id',e.dst),cell('string',nodes.get(e.dst))]));
 }};
 const first=await indexAndVerify(g,client), second=await indexAndVerify(g,client);
 assert.deepEqual(report(first,seed),report(second,seed));assert.equal(edges.size,g.edges.length);
});
const live=process.env.HYDRADB_DISPOSABLE==='yes'&&['HYDRADB_URL','HYDRADB_GRAPH','HYDRADB_CELL','HYDRADB_NAMESPACE','HYDRADB_TOKEN'].every(k=>process.env[k]);
test('live HydraDB round trip matches the offline report and replays',{skip:!live&&'set the HydraDB variables and HYDRADB_DISPOSABLE=yes'},async()=>{
 const g=makeGraph({...fixture,scope:'live-test'}), offline=report(g,seed);
 const first=await indexAndVerify(g,new HydraClient()), second=await indexAndVerify(g,new HydraClient());
 assert.equal(first.edges.length,g.edges.length);
 assert.deepEqual(report(first,seed),offline);assert.deepEqual(report(second,seed),offline);
 await assert.rejects(indexAndVerify(g,new HydraClient({...process.env,HYDRADB_TOKEN:'rejected-'+'x'.repeat(32)})),/HydraDB HTTP 401/);
});
