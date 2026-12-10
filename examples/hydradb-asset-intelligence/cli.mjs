import {readFile} from 'node:fs/promises';
import {HydraClient,indexAndVerify} from './graph.mjs';
import {makeGraph,report} from './application.mjs';
try {
  const [file,seed,mode,...extra]=process.argv.slice(2);
  if(!file||!seed||extra.length||(mode&&mode!=='--live'))throw Error('Usage: node cli.mjs fixture.json Seed:key [--live]');
  const input=JSON.parse(await readFile(file,'utf8'));
  if(input.synthetic!==true)throw Error('Synthetic fixtures only');
  let graph=makeGraph(input);
  // Validate report seed before mutations.
  report(graph,seed);
  if(mode==='--live'){
    if(process.env.HYDRADB_DISPOSABLE!=='yes')throw Error('Dedicated disposable graph opt-in required');
    graph=await indexAndVerify(graph,new HydraClient());
  }
  console.log(JSON.stringify({mode:mode?'live-verified-adjacency':'offline',...report(graph,seed)},null,2));
}catch(e){console.error(e.message);process.exitCode=1;}
