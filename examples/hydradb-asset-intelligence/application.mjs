import {build,traverse} from './graph.mjs';
import {RELATIONSHIPS} from './content.mjs';
export function makeGraph(input){return build(input.scope,input.records,input.links,RELATIONSHIPS);}
export function report(graph,seed){
  if(!seed.startsWith('Asset:')||!graph.owners.has(seed))throw Error('Expected an existing asset');
  const out=(from,type)=>graph.edges.filter(e=>e.from===from&&e.type===type).map(e=>e.to);
  const tags=out(seed,'TAGGED');
  // Assets that share tags with the seed, ordered by the number of shared tags.
  const sharedTags=graph.keys.filter(k=>k.startsWith('Asset:')&&k!==seed)
    .map(asset=>({asset,tags:out(asset,'TAGGED').filter(t=>tags.includes(t)).sort()}))
    .filter(r=>r.tags.length).sort((a,b)=>b.tags.length-a.tags.length||a.asset.localeCompare(b.asset));
  // Pages that name the asset, or a folder above it, in one of their properties.
  const folders=traverse(graph,seed,{depth:5,types:['IN_FOLDER']}).map(x=>x.key);
  const referencedBy=graph.edges.filter(e=>e.type==='REFERENCES'&&(e.to===seed||folders.includes(e.to)))
    .map(e=>({page:e.from,via:e.to})).sort((a,b)=>a.page.localeCompare(b.page)||a.via.localeCompare(b.via));
  return {seed,snapshot:graph.snapshot,tags,format:out(seed,'HAS_FORMAT')[0]??null,sharedTags,referencedBy,missing:graph.missing};
}
