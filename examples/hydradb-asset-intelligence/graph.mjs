import { createHash } from 'node:crypto';
const digest = x => createHash('sha256').update(x).digest('hex');
const name = x => {
  if (typeof x !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(x)) throw Error('Invalid identifier');
  return x;
};
export function build(scope, records, links, allowed) {
  name(scope);
  if (!Array.isArray(allowed) || !allowed.every(t=>/^[A-Z_]{1,40}$/.test(t))) throw Error("Invalid relationship type");
  if (!Array.isArray(records) || records.length > 128 || !Array.isArray(links) || links.length > 512) throw Error('Fixture limits exceeded');
  const nodes = new Map(), edges = new Map(), missing = [];
  for (const {kind, key} of records) {
    const k = `${name(kind)}:${name(key)}`;
    if (nodes.has(k)) throw Error('Duplicate record: '+k);
    nodes.set(k, {kind,key});
  }
  for (const {from,to,type} of links) {
    if (!allowed.includes(type)) throw Error('Unsupported relationship');
    if (!nodes.has(from) || !nodes.has(to)) { missing.push({from,to,type}); continue; }
    edges.set(JSON.stringify([from,type,to]), {from,to,type});
  }
  const keys = [...nodes.keys()].sort(), es = [...edges.keys()].sort().map(k=>edges.get(k));
  const snapshot = digest(JSON.stringify([scope,keys,es.map(e=>[e.from,e.type,e.to])]));
  const owners = new Map(), ids = new Set();
  for (const k of keys) {
    const owner = `${scope}/${snapshot}/${k}`;
    const id = Number.parseInt(digest(owner).slice(0,13),16); // exact 52-bit JS integer
    if (ids.has(id)) throw Error('Numeric identity collision');
    ids.add(id); owners.set(k,{id,owner});
  }
  return {scope,snapshot,keys,edges:es,missing,owners,allowed};
}
export function traverse(graph, seed, {reverse=false, depth=3, types=graph.allowed}={}) {
  if (!graph.owners.has(seed) || !Number.isInteger(depth) || depth<1 || depth>5 || !types.every(t=>graph.allowed.includes(t))) throw Error('Invalid traversal');
  const seen = new Set([seed]), queue=[{key:seed,path:[]}], out=[];
  while(queue.length) {
    const {key,path}=queue.shift();
    if(path.length===depth) continue;
    for(const e of graph.edges) {
      if(!types.includes(e.type) || (reverse?e.to:e.from)!==key) continue;
      const next=reverse?e.from:e.to;
      if(seen.has(next)) continue;
      seen.add(next); const p=[...path,e]; out.push({key:next,path:p}); queue.push({key:next,path:p});
    }
  }
  return out;
}
export class HydraClient {
  constructor(env=process.env) {
    this.url=new URL(env.HYDRADB_URL??'');
    if(this.url.username||this.url.password||this.url.pathname!=='/'||this.url.search||this.url.hash||!(this.url.protocol==='https:'||(this.url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(this.url.hostname)))) throw Error('Expected HTTPS origin or loopback HTTP');
    this.graph=name(env.HYDRADB_GRAPH); this.cell=name(env.HYDRADB_CELL); this.namespace=name(env.HYDRADB_NAMESPACE);
    this.token=env.HYDRADB_TOKEN;
    if(typeof this.token!=='string'||!/^[!-~]{1,4096}$/.test(this.token)) throw Error('Invalid token');
    this.bookmark=null;
  }
  async query(query,parameters,write=false) {
    const body=JSON.stringify({cell_id:this.cell,query,parameters,page_size:129,...(this.bookmark?{bookmark:this.bookmark}:{consistency:'strong'})});
    if(Buffer.byteLength(body)>128*1024) throw Error('Request too large');
    const response=await fetch(new URL(`/v1/graphs/${this.graph}/query`,this.url),{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json','Authorization':`Bearer ${this.token}`,'X-Graph-Namespace':this.namespace},body});
    if(response.status!==200) {await response.body?.cancel(); throw Error(`HydraDB HTTP ${response.status}`);}
    const chunks=[];let size=0;
    for await(const chunk of response.body){size+=chunk.length;if(size>256*1024)throw Error('Response too large');chunks.push(chunk);}
    const p=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!p||p.error||!Array.isArray(p.columns)||!Array.isArray(p.rows)||p.rows.length>128||p.next_cursor!==null||typeof p.bookmark!=='string'||!p.bookmark||p.bookmark.length>4096)throw Error('Invalid or incomplete HydraDB response');
    if(write&&(p.columns.length||p.rows.length))throw Error('Unexpected mutation response');
    this.bookmark=p.bookmark;
    return p;
  }
}
function decode(p, columns) {
  if(JSON.stringify(p.columns)!==JSON.stringify(columns))throw Error('Unexpected columns');
  return p.rows.map(row=>{
    if(!Array.isArray(row)||row.length!==2||row[0]?.type!=='vertex_id'||!Number.isSafeInteger(row[0].value)||row[0].value<0||row[1]?.type!=='string'||typeof row[1].value!=='string')throw Error('Unexpected typed row');
    return {id:row[0].value,owner:row[1].value};
  });
}
export async function indexAndVerify(graph, client) {
  // Single writer, dedicated disposable graph. Preflight every ID before writing.
  for(const value of graph.owners.values()) {
    const p=await client.query('MATCH (n {id: $id}) RETURN n.id AS id, n.owner AS owner',{id:value.id});
    const rows=decode(p,['id','owner']);
    if(rows.length>1 || rows.some(r=>r.id!==value.id||r.owner!==value.owner))throw Error('Foreign or colliding vertex');
  }
  const nodes=[...graph.owners.values()];
  if(nodes.length)await client.query('UNWIND $rows AS row MERGE (n {id: row.id}) SET n:AdobeDemoRecord, n.owner = row.owner',{rows:nodes},true);
  for(const type of graph.allowed) {
    const rows=graph.edges.filter(e=>e.type===type).map(e=>({src:graph.owners.get(e.from).id,dst:graph.owners.get(e.to).id}));
    if(rows.length) await client.query(`UNWIND $rows AS row CREATE (a {id: row.src})-[:${type}]->(b {id: row.dst})`,{rows},true);
  }
  // Read actual directed adjacency from HydraDB; reject missing, extra or foreign edges.
  const byOwner=new Map([...graph.owners].map(([key,v])=>[v.owner,key]));
  const verified=[];
  for(const [key,v] of graph.owners) for(const type of graph.allowed) {
    const p=await client.query(`MATCH (a {id: $id})-[:${type}]->(b) RETURN b.id AS id, b.owner AS owner`,{id:v.id});
    const rows=decode(p,['id','owner']);
    const actual=rows.map(r=>{const k=byOwner.get(r.owner);if(!k||graph.owners.get(k).id!==r.id)throw Error('Foreign neighbor');return k;}).sort();
    const expected=graph.edges.filter(e=>e.from===key&&e.type===type).map(e=>e.to).sort();
    if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Graph verification mismatch');
    for(const to of actual)verified.push({from:key,to,type});
  }
  return {...graph,edges:verified};
}
