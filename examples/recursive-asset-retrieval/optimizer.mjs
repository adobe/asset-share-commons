export function evolve({baseline,train,holdout,score,operators,iterations=12,budget=60,guard=()=>true,seed=1}) {
  if (!Number.isInteger(iterations)||iterations<1||!Number.isInteger(budget)||budget<1||!Number.isInteger(seed)||!train.length||!holdout.length||!operators.length) throw new Error("Invalid evaluation configuration");
  const clone=x=>JSON.parse(JSON.stringify(x));
  const measure=(p,rows)=>{const v=score(p,rows);if(!Number.isFinite(v))throw new Error("Invalid score");return v};
  if(!guard(baseline))throw new Error("Invalid baseline");
  let state=seed>>>0;
  const random=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296};
  const stats=operators.map(o=>({name:o.name,trials:0,reward:0}));
  let best=clone(baseline),bestScore=measure(best,train),used=0;
  const initialTrain=bestScore, history=[];
  for(let i=0;i<iterations&&used<budget;i++){
    const index=stats.findIndex(s=>s.trials===0);
    const chosen=index>=0?index:random()<0.2?Math.floor(random()*operators.length):stats.reduce((a,s,j)=>s.reward/Math.max(1,s.trials)>stats[a].reward/Math.max(1,stats[a].trials)?j:a,0);
    const s=stats[chosen],candidate=operators[chosen].apply(clone(best),random);s.trials++;used++;
    if(!guard(candidate)){history.push({iteration:i+1,operator:s.name,accepted:false,reason:"constraint"});continue}
    const value=measure(candidate,train),reward=Math.max(0,value-bestScore);
    s.reward+=reward;
    const accepted=value>bestScore+1e-12;
    if(accepted){best=clone(candidate);bestScore=value}
    history.push({iteration:i+1,operator:s.name,accepted,score:value});
  }
  const baseHoldout=measure(baseline,holdout),candidateHoldout=measure(best,holdout);
  return {schemaVersion:1,baseline:clone(baseline),candidate:best,training:{baseline:initialTrain,candidate:bestScore},holdout:{baseline:baseHoldout,candidate:candidateHoldout},recommended:bestScore>initialTrain+1e-12&&candidateHoldout>baseHoldout+1e-12,approvalRequired:true,evaluations:used,history,operatorStats:stats};
}

export function retrievalScore(weights,queries){
  let sum=0;
  for(const q of queries){
    const allowed=q.assets.filter(a=>a.authorized===true);
    const rank=a=>weights.lexical*a.lexical+weights.semantic*a.semantic+weights.metadata*a.metadata;
    const ordered=[...allowed].sort((a,b)=>rank(b)-rank(a)||a.id.localeCompare(b.id));
    const ideal=[...allowed].sort((a,b)=>b.relevance-a.relevance);
    const dcg=xs=>xs.slice(0,3).reduce((v,a,i)=>v+(2**a.relevance-1)/Math.log2(i+2),0);
    sum+=dcg(ideal)?dcg(ordered)/dcg(ideal):0;
  }
  return sum/queries.length;
}

export function retrievalDemo(){
  const baseline={lexical:1,semantic:0,metadata:0};
  const fixture=(prefix,shift)=>Array.from({length:6},(_,i)=>({id:prefix+i,assets:[{id:"a",authorized:true,lexical:0.9,semantic:0.1,metadata:0.3,relevance:0},{id:"b",authorized:true,lexical:0.3,semantic:0.9-shift,metadata:0.8,relevance:3},{id:"c",authorized:true,lexical:0.5,semantic:0.5,metadata:0.6,relevance:1},{id:"private",authorized:false,lexical:1,semantic:1,metadata:1,relevance:3}]}));
  return evolve({baseline,train:fixture("t",0),holdout:fixture("h",0.05),score:retrievalScore,operators:Object.keys(baseline).map(k=>({name:k,apply:p=>({...p,[k]:p[k]+1})})),guard:p=>Object.keys(baseline).every(k=>Number.isInteger(p[k])&&p[k]>=0&&p[k]<=20)});
}
