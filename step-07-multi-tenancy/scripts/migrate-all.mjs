import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const shared=process.env.DATABASE_URL, enterprise=process.env.ENTERPRISE_DATABASE_URL;
if (!shared || !enterprise || shared===enterprise || new URL(shared).host===new URL(enterprise).host)
 throw new Error('Set distinct shared and enterprise owner URLs in the ignored .dev.vars file.');
for(const [name,url] of [['shared',shared],['enterprise',enterprise]]){
 console.log('Migrating '+name+' database');
 const r=spawnSync(process.execPath,[fileURLToPath(new URL('./migrate.mjs',import.meta.url))],{env:{...process.env,DATABASE_URL:url},stdio:'inherit'});
 if(r.status!==0) process.exit(r.status??1);
}
