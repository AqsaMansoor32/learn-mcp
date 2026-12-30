import EmbeddedPostgres from 'embedded-postgres';
import { mkdtemp, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { answer, compare, businessQuestions, withReadOnly } from '../src/sales.ts';
const server=createServer();
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const port=server.address().port;
await new Promise(resolve=>server.close(resolve));
const dir=await mkdtemp(join(tmpdir(),'stockroom-step05-test-'));
const password=randomBytes(18).toString('hex');
const postgres=new EmbeddedPostgres({databaseDir:join(dir,'db'),user:'postgres',password,port,persistent:false,autoRehydrateSymlinks:true,onLog:message=>{if (/FATAL|PANIC/.test(message)) console.error(message)},onError:console.error});
let started=false,client;
const url=`postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
const run=(script,...args)=>execFileSync(process.execPath,[fileURLToPath(new URL(script,import.meta.url)),...args],{env:{...process.env,DATABASE_URL:url},stdio:'inherit'});
try {
 await postgres.initialise();
 await appendFile(join(dir,'db','postgresql.conf'), "\nunix_socket_directories = ''\nlisten_addresses = '127.0.0.1'\n");
 await postgres.start();started=true;
 run('./migrate.mjs');run('./migrate.mjs');
 run('./seed-company.mjs','test-company-a');run('./seed-company.mjs','test-company-a');
 run('./seed-company.mjs','test-company-b');
 client=postgres.getPgClient();await client.connect();
 const scalar=async(sql,p=[])=>Object.values((await client.query(sql,p)).rows[0])[0];
 assert.equal(await scalar('SELECT count(*)::int FROM schema_migrations'),4);
 assert.equal(await scalar("SELECT count(*)::int FROM staging.flat_sales WHERE org_id='demo-company'"),95);
 assert.equal(await scalar("SELECT count(*)::int FROM staging.sales_1nf WHERE org_id='demo-company'"),96);
 assert.equal(await scalar("SELECT count(*)::int FROM orders WHERE org_id='test-company-a'"),48);
 assert.equal(await scalar("SELECT count(*)::int FROM order_items WHERE org_id='test-company-a'"),96);
 console.log('PASS numbered migrations, split cells, idempotent seed and order/line counts');
 for(const question of businessQuestions){
  const rows=await withReadOnly(url,db=>answer(db,'test-company-a',question,'2026-01-01','2027-01-01',10));
  assert.ok(rows.length,`No rows for ${question}`);
 }
 const all=await withReadOnly(url,db=>answer(db,'test-company-a','sales_summary','2026-01-01','2027-01-01',10));
 const empty=await withReadOnly(url,db=>answer(db,'not-seeded','sales_summary','2026-01-01','2027-01-01',10));
 assert.equal(all[0].orders,48);assert.equal(empty[0].orders,0);
 console.log('PASS all ten fixed queries and empty-company isolation');
 const comparison=await withReadOnly(url,db=>compare(db,'test-company-a','2026-01-01','2027-01-01'));
 assert.equal(comparison.cityConflicts.length,1);
 assert.equal(comparison.cityConflicts[0].current_city,'Lahore');
 assert.equal(comparison.spreadsheet.packed_rows,1);
 assert.equal(comparison.flat.reduce((n,r)=>n+Number(r.revenue)*100,0),comparison.normalized.reduce((n,r)=>n+Number(r.revenue)*100,0));
 console.log('PASS equal flat and normalized revenue; conflicting city shown');
 await client.query("UPDATE products SET catalog_price=catalog_price+1000 WHERE org_id='test-company-a'");
 const after=await withReadOnly(url,db=>answer(db,'test-company-a','sales_summary','2026-01-01','2027-01-01',10));
 assert.deepEqual(after,all);
 await client.query("UPDATE order_items SET quantity=quantity+1 WHERE org_id='test-company-b' AND order_id='ORD-001'");
 const other=await withReadOnly(url,db=>answer(db,'test-company-b','sales_summary','2026-01-01','2027-01-01',10));
 assert.notEqual(other[0].revenue,all[0].revenue);
 assert.deepEqual(await withReadOnly(url,db=>answer(db,'test-company-a','sales_summary','2026-01-01','2027-01-01',10)),all);
 await assert.rejects(client.query("INSERT INTO orders VALUES ('not-seeded','BAD','C01','2026-01-01')"),{code:'23503'});
 await assert.rejects(client.query("UPDATE order_items SET quantity=0 WHERE org_id='test-company-a' AND order_id='ORD-001'"),{code:'23514'});
 await assert.rejects(withReadOnly(url,db=>db.query("DELETE FROM customers WHERE org_id='test-company-a'")),{code:'25006'});
 console.log('PASS historical prices, different tenant totals, composite FK, CHECK and read-only transaction');
 await client.query('BEGIN');
 try{
  await client.query("INSERT INTO customers VALUES ('test-company-a','NEW','New customer','new@example.test','Lahore')");
  assert.equal(await scalar("SELECT count(*)::int FROM customers WHERE org_id='test-company-a' AND customer_id='NEW'"),1);
  assert.equal(await scalar("SELECT count(*)::int FROM orders WHERE org_id='test-company-a' AND customer_id='NEW'"),0);
  // Flat insert cannot describe a new customer without order/product fields.
  await client.query("SAVEPOINT insert_anomaly");
  await assert.rejects(client.query("INSERT INTO staging.flat_sales(org_id,source_row,customer_id,customer_name,customer_email,customer_city) VALUES('test-company-a',999,'NEW','New customer','new@example.test','Lahore')"),{code:'23502'});
  await client.query("ROLLBACK TO SAVEPOINT insert_anomaly");
  await client.query("DELETE FROM staging.flat_sales WHERE org_id='test-company-a' AND customer_id='C01'");
  assert.equal(await scalar("SELECT count(*)::int FROM staging.flat_sales WHERE org_id='test-company-a' AND customer_id='C01'"),0);
  assert.equal(await scalar("SELECT count(*)::int FROM customers WHERE org_id='test-company-a' AND customer_id='C01'"),1);
 }finally{await client.query('ROLLBACK');}
 console.log('PASS reproducible flat insert/delete anomalies; transaction rolled back');
 console.log('All real Postgres checks passed.');
}finally{
 if(client)await client.end();
 if(started)await postgres.stop();
 await rm(dir,{recursive:true,force:true});
}
