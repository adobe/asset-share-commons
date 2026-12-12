import {build,traverse} from './graph.mjs';
const weights={CAMPAIGN:35,PRODUCT:25,COLLECTION:15,BRAND:10,TAG:10,MARKET:5};
const allowed=[...Object.keys(weights),'DERIVED_FROM','REFERENCES'];
export function makeGraph(input){return build(input.scope,input.records,input.links,allowed);}
export function report(graph,seed){
  if(!seed.startsWith('Asset:')||!graph.owners.has(seed))throw Error('Expected an existing asset');
  const origin=graph.edges.filter(e=>e.from===seed&&Object.hasOwn(weights,e.type));
  const recommendations=[];
  for(const candidate of graph.keys.filter(k=>k.startsWith('Asset:')&&k!==seed)){
    const evidence=origin.filter(e=>graph.edges.some(x=>x.from===candidate&&x.type===e.type&&x.to===e.to));
    const score=[...new Set(evidence.map(e=>e.type))].reduce((n,t)=>n+weights[t],0);
    if(score)recommendations.push({asset:candidate,score,evidence:evidence.map(e=>({relationship:e.type,shared:e.to}))});
  }
  recommendations.sort((a,b)=>b.score-a.score||a.asset.localeCompare(b.asset));
  return {seed,snapshot:graph.snapshot,recommendations,impact:traverse(graph,seed,{reverse:true,types:['DERIVED_FROM','REFERENCES']}),missing:graph.missing};
}
