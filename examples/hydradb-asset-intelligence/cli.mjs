import {HydraClient,indexAndVerify} from './graph.mjs';
import {makeGraph,report} from './application.mjs';
import {loadContent} from './content.mjs';
try {
  const args=process.argv.slice(2), live=args.at(-1)==='--live';
  if(live)args.pop();
  const [seed,root,...extra]=args;
  if(!seed||extra.length)throw Error('Usage: node cli.mjs <Asset:key> [jcr_root] [--live]');
  let graph=makeGraph(await loadContent(root));
  // Validate report seed before mutations.
  report(graph,seed);
  if(live){
    if(process.env.HYDRADB_DISPOSABLE!=='yes')throw Error('Dedicated disposable graph opt-in required');
    graph=await indexAndVerify(graph,new HydraClient());
  }
  console.log(JSON.stringify({mode:live?'live-verified-adjacency':'offline',...report(graph,seed)},null,2));
}catch(e){console.error(e.message);process.exitCode=1;}
