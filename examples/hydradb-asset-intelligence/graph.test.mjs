import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeGraph,report} from './application.mjs';
import {HydraClient,indexAndVerify} from './graph.mjs';
import {loadContent} from './content.mjs';

// Exact expectations use a small content package written here in the FileVault format,
// so edits to ui.content.sample cannot invalidate them.
const root=await mkdtemp(join(tmpdir(),'jcr-root-'));
test.after(()=>rm(root,{recursive:true,force:true}));
const xml=(type,body='')=>`<?xml version="1.0" encoding="UTF-8"?>\n<jcr:root jcr:primaryType="${type}">${body}</jcr:root>\n`;
const asset=(tags,format)=>xml('dam:Asset',`<jcr:content jcr:primaryType="dam:AssetContent"><metadata cq:tags="${tags}" dc:format="${format}" jcr:primaryType="nt:unstructured"/></jcr:content>`);
const page=body=>xml('cq:Page',`<jcr:content jcr:primaryType="cq:PageContent">${body}</jcr:content>`);
const files={
 'dam/site':xml('sling:OrderedFolder'),
 'dam/site/pictures':xml('sling:Folder'),
 'dam/site/pictures/a.jpg':asset('[style:color,shape:wide]','image/jpeg'),
 'dam/site/pictures/a.jpg/_jcr_content/renditions/original.dir':xml('nt:file'),
 'dam/site/pictures/b.jpg':asset('[shape:wide,style:color]','image/jpeg'),
 'dam/site/pictures/c.png':asset('[style:color]','image/png'),
 'dam/site/logo.png':asset('[]','image/png'),
 'site/home':page('<search paths="[/content/dam/site/pictures]"/><header logoPath="/content/dam/site/logo.png"/>'),
 'site/details':page('<image placeholderPath="/content/dam/site/pictures/a.jpg" missingImage="/content/dam/site/removed.jpg"/>'),
 'site/about':page('<text text="&lt;p&gt;No assets&lt;/p&gt;"/>'),
};
for(const [path,body] of Object.entries(files)){
 const dir=join(root,'content',path);
 await mkdir(dir,{recursive:true});await writeFile(join(dir,'.content.xml'),body);
}
const all=await loadContent(root,'test'), seed='Asset:site.pictures.a.jpg';
// The page with a dangling reference is left out of the fixture the generic tests share.
const fixture={...all,links:all.links.filter(l=>l.to!=='Asset:site.removed.jpg')};
test('deterministic snapshot and safe exact identities',()=>{
 const a=makeGraph(fixture), b=makeGraph({...fixture,records:[...fixture.records].reverse(),links:[...fixture.links].reverse()});
 assert.equal(a.snapshot,b.snapshot); assert.deepEqual([...a.owners],[...b.owners]); assert.ok([...a.owners.values()].every(v=>Number.isSafeInteger(v.id)));
});
test('scope changes identities',()=>{const a=makeGraph(fixture),b=makeGraph({...fixture,scope:'other'});assert.notEqual(a.owners.get(seed).id,b.owners.get(seed).id);});
test('duplicate links deduplicated and missing references reported',()=>{const a=makeGraph({...fixture,links:[...fixture.links,fixture.links[0],{...fixture.links[0],to:'Missing:x'}]});assert.equal(a.edges.length,fixture.links.length);assert.equal(a.missing.length,1);});
test('invalid keys and relationship types fail closed',()=>{assert.throws(()=>makeGraph({...fixture,scope:'bad/scope'}));assert.throws(()=>makeGraph({...fixture,links:[{...fixture.links[0],type:'BAD'}]}));});
test('content package becomes assets, folders, tags, formats and page references',()=>{
 assert.deepEqual(all.records.map(r=>`${r.kind}:${r.key}`).sort(),['Asset:site.logo.png','Asset:site.pictures.a.jpg','Asset:site.pictures.b.jpg','Asset:site.pictures.c.png','Folder:site','Folder:site.pictures','Format:image.jpeg','Format:image.png','Page:site.details','Page:site.home','Tag:shape.wide','Tag:style.color']);
 const r=report(makeGraph(fixture),seed);
 assert.deepEqual(r.tags,['Tag:shape.wide','Tag:style.color']);assert.equal(r.format,'Format:image.jpeg');
 assert.deepEqual(r.sharedTags,[{asset:'Asset:site.pictures.b.jpg',tags:['Tag:shape.wide','Tag:style.color']},{asset:'Asset:site.pictures.c.png',tags:['Tag:style.color']}]);
 assert.deepEqual(r.referencedBy,[{page:'Page:site.details',via:seed},{page:'Page:site.home',via:'Folder:site.pictures'}]);
 assert.deepEqual(report(makeGraph(fixture),'Asset:site.logo.png').referencedBy,[{page:'Page:site.home',via:'Asset:site.logo.png'}]);
 assert.deepEqual(r.missing,[]);
});
test('a page property that points at a missing asset is reported',()=>{
 assert.deepEqual(makeGraph(all).missing,[{from:'Page:site.details',to:'Asset:site.removed.jpg',type:'REFERENCES'}]);
 assert.throws(()=>report(makeGraph(all),'Asset:site.removed.jpg'),/existing asset/);
});
// The shipped sample content is checked for invariants only, never for exact content.
test('every DAM reference in ui.content.sample resolves',async()=>{
 const input=await loadContent(), graph=makeGraph(input);
 assert.deepEqual(graph.missing,[]);
 for(const kind of ['Asset','Folder','Page'])assert.ok(input.records.some(r=>r.kind===kind),kind);
 for(const k of graph.keys.filter(k=>k.startsWith('Asset:')))assert.ok(graph.edges.some(e=>e.from===k&&e.type==='IN_FOLDER'),k);
});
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
