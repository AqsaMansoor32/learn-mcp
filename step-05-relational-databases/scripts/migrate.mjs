import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const url=process.env.DATABASE_URL;
if(!url) throw new Error('Set DATABASE_URL in the ignored .dev.vars (dev branch only).');
const client=new pg.Client({connectionString:url,connectionTimeoutMillis:10000});
client.on('error',()=>console.error('Migration database connection interrupted.'));
await client.connect();
try {
 await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
 await client.query('SELECT pg_advisory_lock(5042026)');
 try {
  const dir=new URL('../db/migrations/',import.meta.url);
  for(const file of (await readdir(dir)).filter(x=>/^\d+_.+\.sql$/.test(x)).sort()){
   const sql=await readFile(new URL(file,dir),'utf8');
   const checksum=createHash('sha256').update(sql).digest('hex');
   const prior=await client.query('SELECT checksum FROM schema_migrations WHERE name=$1',[file]);
   if(prior.rowCount){if(prior.rows[0].checksum!==checksum) throw new Error('Applied migration changed: '+file);continue;}
   await client.query('BEGIN');
   try{await client.query(sql);await client.query('INSERT INTO schema_migrations(name,checksum) VALUES ($1,$2)',[file,checksum]);await client.query('COMMIT');console.log('Applied '+file);}
   catch(e){await client.query('ROLLBACK');throw e;}
  }
 }finally{await client.query('SELECT pg_advisory_unlock(5042026)');}
}finally{await client.end();}
