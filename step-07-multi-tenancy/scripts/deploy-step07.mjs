// Run only inside step-07-multi-tenancy after npm ci.
// Provision named Step 07 resources only; verify list results, then deploy once.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
const root=process.cwd();
if(path.basename(root)!=='step-07-multi-tenancy')throw Error('Open the step-07-multi-tenancy folder first.');
const configFile=path.join(root,'cloudflare.config.ts');
const cli=path.join(root,'node_modules','cf','bin','cf');
if(!fs.existsSync(cli))throw Error('First run npm ci.');
let config=fs.readFileSync(configFile,'utf8');
for(const value of ['learn-mcp-step-07','ae716888eca84013b40b55a10a299332','2d08b0397c584650872d48f28e99d5f5']){
 if(!config.includes(value))throw Error('Unexpected Step 07 configuration; stop.');
}
function call(args, capture=false){
 console.log('cf '+args.filter((item,i)=>args[i-1]!=='--secrets-file').join(' '));
 const r=spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',stdio:capture?['inherit','pipe','inherit']:'inherit',shell:false});
 if(r.error||r.status!==0)throw Error('Cloudflare command did not succeed. Stop and inspect the output.');
 if(capture) return r.stdout;
}
function arrayResult(out){
 // CLI prints progress / result_info before the JSON array. Extract only a complete array.
 const cleaned=out.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g,'');
 for(let i=cleaned.indexOf('[');i>=0;i=cleaned.indexOf('[',i+1)){
  const end=cleaned.lastIndexOf(']');
  if(end<=i)continue;
  try{const a=JSON.parse(cleaned.slice(i,end+1));if(Array.isArray(a))return a;}catch{}
 }
 throw Error('Could not recognize the resource list; stop before creating anything.');
}
const d1Name='learn-mcp-step-07-auth';
const kvName='learn-mcp-step-07-settings';
function d1List(){return arrayResult(call(['d1','list','--name',d1Name,'--per-page','100'],true)).filter(x=>x.name===d1Name);}
function kvList(){return arrayResult(call(['kv','namespaces','list','--per-page','100'],true)).filter(x=>x.title===kvName);}
const current=await fetch('https://learn-mcp-step-07.aqsa-mansooor001.workers.dev/mcp').catch(()=>null);
if(current?.status===401)throw Error('Step 07 already responds to MCP. Do not rerun this initial deployment; ask My Buddy to verify.');
let d1=d1List();
if(!d1.length){call(['d1','create','--name',d1Name,'--primary-location-hint','apac']);d1=d1List();}
if(d1.length!==1||!/^[-a-f0-9]{36}$/i.test(d1[0].uuid))throw Error('Could not verify exactly one real Step 07 D1 database.');
let kv=kvList();
if(!kv.length){call(['kv','namespaces','create','--title',kvName]);kv=kvList();}
if(kv.length!==1||!/^[a-f0-9]{32}$/i.test(kv[0].id))throw Error('Could not verify exactly one real Step 07 KV namespace.');
const d1Id=d1[0].uuid,kvId=kv[0].id;
console.log(JSON.stringify({D1_ID:d1Id,KV_ID:kvId},null,2));
config=config.replace(/AUTH_DB: bindings\.d1\(\{ id: "[^"]+", name: "learn-mcp-step-07-auth" \}\)/,
 `AUTH_DB: bindings.d1({ id: "${d1Id}", name: "learn-mcp-step-07-auth" })`);
config=config.replace(/SETTINGS: bindings\.kv\([^\n]*\),/,
 `SETTINGS: bindings.kv({ id: "${kvId}" }),`);
if(!config.includes(d1Id)||!config.includes(kvId))throw Error('Could not update the Step 07 binding configuration.');
fs.writeFileSync(configFile,config);
call(['d1','migrations','apply',d1Id,'--dir','migrations','--local']);
call(['d1','migrations','apply',d1Id,'--dir','migrations']);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stockroom-step07-'));
try{
 const secretFile=path.join(temp,'secret.json');
 fs.writeFileSync(secretFile,JSON.stringify({BETTER_AUTH_SECRET:randomBytes(32).toString('base64url')}),{mode:0o600});
 call(['deploy','--dry-run','--no-provision','--secrets-file',secretFile]);
 call(['deploy','--no-provision','--secrets-file',secretFile]);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log('Step 07 deployment command completed. Send the deployment output, D1_ID and KV_ID to My Buddy. Never share passwords.');
