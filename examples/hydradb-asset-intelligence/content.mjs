import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const REPO=fileURLToPath(new URL('../../',import.meta.url));
export const SAMPLE_CONTENT=join(REPO,'ui.content.sample/src/main/content/jcr_root');
export const RELATIONSHIPS=['IN_FOLDER','TAGGED','HAS_FORMAT','REFERENCES'];

const unescape=s=>s.replace(/&(lt|gt|quot|apos|amp);/g,(_,e)=>({lt:'<',gt:'>',quot:'"',apos:"'",amp:'&'})[e]);
const attributes=tag=>Object.fromEntries([...tag.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([,k,v])=>[k,unescape(v)]));
// FileVault writes multi-value properties as "[a,b]", optionally after a "{Type}" hint.
const values=v=>{const m=/^(?:\{\w+\})?\[(.*)\]$/s.exec(v);return m?m[1].split(',').filter(Boolean):[v]};
const element=(xml,name)=>attributes(new RegExp(`<${name}(?:\\s+[\\w:.-]+="[^"]*")*`).exec(xml)?.[0]??'');
// Graph identifiers allow no "/" or ":", so repository paths and tag IDs use ".".
const key=(path,prefix)=>path.slice(prefix.length).replace(/[/:]/g,'.');
const DAM='/content/dam/', CONTENT='/content/';

async function walk(root,path,visit){
 let xml;
 try{xml=await readFile(join(root,path,'.content.xml'),'utf8')}catch(e){if(e.code!=='ENOENT')throw e}
 if(xml!==undefined&&await visit(path,xml)===false)return;
 for(const entry of await readdir(join(root,path),{withFileTypes:true}))
  if(entry.isDirectory()&&!entry.name.startsWith('_'))await walk(root,`${path}/${entry.name}`,visit);
}

// Reads a FileVault content package (jcr_root) and returns the DAM assets with their
// folders, tags and formats, plus the pages whose properties point into the DAM.
export async function loadContent(root=SAMPLE_CONTENT,scope='sample-content'){
 const records=[],links=[],seen=new Set();
 const add=(kind,k)=>{const id=`${kind}:${k}`;if(!seen.has(id)){seen.add(id);records.push({kind,key:k})}return id};
 await walk(root,'/content/dam',(path,xml)=>{
  if(path+'/'===DAM)return true;
  const type=element(xml,'jcr:root')['jcr:primaryType'], parent=path.slice(0,path.lastIndexOf('/'));
  if(type!=='dam:Asset'&&!/Folder$/.test(type??''))return true;
  const id=add(type==='dam:Asset'?'Asset':'Folder',key(path,DAM));
  if(parent+'/'!==DAM)links.push({from:id,to:`Folder:${key(parent,DAM)}`,type:'IN_FOLDER'});
  if(type!=='dam:Asset')return true;
  const metadata=element(xml,'metadata');
  for(const tag of values(metadata['cq:tags']??'[]'))links.push({from:id,to:add('Tag',key(tag,'')),type:'TAGGED'});
  if(metadata['dc:format'])links.push({from:id,to:add('Format',key(metadata['dc:format'],'')),type:'HAS_FORMAT'});
  return false; // renditions and sub-assets are not separate records
 });
 await walk(root,'/content',(path,xml)=>{
  if(path==='/content/dam')return false;
  if(element(xml,'jcr:root')['jcr:primaryType']!=='cq:Page')return true;
  const targets=new Set([...xml.matchAll(/="([^"]*)"/g)].flatMap(([,v])=>values(unescape(v))).filter(v=>v.startsWith(DAM)));
  if(!targets.size)return true;
  const id=add('Page',key(path,CONTENT));
  for(const target of targets){
   const k=key(target,DAM);
   links.push({from:id,to:seen.has(`Folder:${k}`)?`Folder:${k}`:`Asset:${k}`,type:'REFERENCES'});
  }
  return true;
 });
 return {scope,records,links};
}
