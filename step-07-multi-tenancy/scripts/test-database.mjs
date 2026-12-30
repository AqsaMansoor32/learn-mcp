import EmbeddedPostgres from 'embedded-postgres';
import { mkdtemp, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../src/router.ts';
import { readSettings,writeSettings } from '../src/settings.ts';
import { getOrder,forTenant, listOrders, listQuery, summary, createOrder, customerQuery, productsQuery, orderInsert, itemInsert } from '../src/production.ts';
const server=createServer();
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const port=server.address().port;
await new Promise(resolve=>server.close(resolve));
const dir=await mkdtemp(join(tmpdir(),'stockroom-step07-test-'));
const password=randomBytes(18).toString('hex');
const postgres=new EmbeddedPostgres({databaseDir:join(dir,'db'),user:'postgres',password,port,persistent:false,autoRehydrateSymlinks:true,onLog:message=>{if (/FATAL|PANIC/.test(message)) console.error(message)},onError:console.error});
let started=false,client;
const url=`postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
const runOn=(databaseUrl,script,...args)=>execFileSync(process.execPath,[fileURLToPath(new URL(script,import.meta.url)),...args],{env:{...process.env,DATABASE_URL:databaseUrl},stdio:'inherit'});
const run=(script,...args)=>runOn(url,script,...args);
const connectorPassword=randomBytes(18).toString('hex');
const runtimeUrl=`postgresql://stockroom_step07_connector:${connectorPassword}@127.0.0.1:${port}/postgres`;
const ctx=orgId=>({url:runtimeUrl,principal:{orgId}});
const period={startDate:'2026-01-01',endDate:'2027-01-01'};
const a='test-company-a',b='test-company-b';
const tables=['customers','categories','products','orders','order_items','staging.flat_sales','staging.sales_1nf','staging.orders_2nf','staging.products_2nf','staging.items_2nf'];
const insertOutsider=`INSERT INTO orders(org_id,order_id,customer_id,order_date) VALUES ('test-company-b','MATRIX-PROBE','C01','2026-12-30')`;
try{
 await postgres.initialise();
 await appendFile(join(dir,'db','postgresql.conf'),"\nunix_socket_directories = ''\nlisten_addresses = '127.0.0.1'\n");
 await postgres.start();started=true;
 run('./migrate.mjs');run('./migrate.mjs');
 run('./seed-company.mjs',a);run('./seed-company.mjs',a);run('./seed-company.mjs',b);
 client=postgres.getPgClient();await client.connect();
 await client.query("ALTER ROLE stockroom_step07_connector PASSWORD '"+connectorPassword+"'");
 const roles=(await client.query("SELECT rolname,rolbypassrls,rolsuper,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname IN ('stockroom_step07_owner','stockroom_step07_connector')")).rows;
 assert.equal(roles.length,2);assert.ok(roles.every(r=>!r.rolbypassrls&&!r.rolsuper&&!r.rolcreaterole&&!r.rolcreatedb));
 for(const table of tables){
   const flags=(await client.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass",[table])).rows[0];
   assert.deepEqual(flags,{relrowsecurity:true,relforcerowsecurity:true});
   for(const role of roles)assert.equal((await client.query("SELECT has_table_privilege($1,$2,'TRUNCATE') AS allowed",[role.rolname,table])).rows[0].allowed,false);
 }
 const security=(await client.query("SELECT to_regrole('stockroom_step07_connector') IS NOT NULL AS present, has_schema_privilege('stockroom_step07_connector','public','CREATE') AS ddl")).rows[0];
 assert.equal(security.ddl,false);
 assert.equal((await client.query("SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid WHERE n.nspname IN ('public','staging') AND p.prosecdef AND has_function_privilege('stockroom_step07_connector',p.oid,'EXECUTE')")).rows[0].n,0);
 console.log('PASS role checks, forced RLS on ten tables, no TRUNCATE, no schema creation or reachable security-definer functions');
 // Insert distinct marker only in B, using the migration administrator to assume limited owner.
 await client.query('BEGIN');await client.query('SET LOCAL ROLE stockroom_step07_owner');
 await client.query("SELECT set_config('app.tenant_id',$1,true)",[b]);
 await client.query("INSERT INTO orders VALUES ($1,'B-ONLY','C01','2026-12-30')",[b]);
 await client.query("INSERT INTO order_items VALUES ($1,'B-ONLY',1,'P01',2,650)",[b]);await client.query('COMMIT');
 const base=await forTenant(ctx(a),(db,org)=>summary(db,org,{...period,groupBy:'month',limit:12}));
 assert.deepEqual(base.totals,{orders:48,units:376,revenue:'350216.00'});
 assert.equal((await forTenant(ctx(b),(db,org)=>summary(db,org,{...period,groupBy:'month',limit:12}))).totals.orders,49);
 for(const groupBy of ['month','product','customer'])assert.ok((await forTenant(ctx(a),(db,org)=>summary(db,org,{...period,groupBy,limit:3}))).groups.length<=3);
 let cursor,found=new Set();
 do{const page=await forTenant(ctx(a),(db,org)=>listOrders(db,org,{...period,limit:7,cursor}));for(const order of page.orders){assert.ok(!found.has(order.order_id));found.add(order.order_id);}cursor=page.nextCursor??undefined;}while(cursor);
 assert.equal(found.size,48);assert.equal(found.has('B-ONLY'),false);
 const filtered=await forTenant(ctx(a),(db,org)=>listOrders(db,org,{...period,customerId:'C01',productId:'P01',limit:50}));assert.ok(filtered.orders.length>0);assert.ok(filtered.orders.every(o=>o.customer_id==='C01'));
 console.log('PASS paging, filters, summary by month/product/customer and distinct tenant totals');
 // Every table can be checked through the forced owner; the connector cannot read staging.
 await client.query('BEGIN');await client.query('SET LOCAL ROLE stockroom_step07_owner');await client.query("SELECT set_config('app.tenant_id',$1,true)",[a]);
 for(const t of tables){const rows=(await client.query(`SELECT DISTINCT org_id FROM ${t}`)).rows;assert.deepEqual(rows,[{org_id:a}]);assert.equal((await client.query(`SELECT count(*)::int AS n FROM ${t} WHERE org_id=$1`,[b])).rows[0].n,0);}
 await client.query('COMMIT');
 await forTenant(ctx(a),async db=>{for(const t of tables.slice(0,5)){assert.deepEqual((await db.query(`SELECT DISTINCT org_id FROM ${t}`)).rows,[{org_id:a}]);assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${t} WHERE org_id=$1`,[b])).rows[0].n,0);}});
 for(const t of tables.slice(5))await assert.rejects(forTenant(ctx(a),db=>db.query(`SELECT * FROM ${t}`)),{code:'42501'});
 await assert.rejects(forTenant(ctx(a),db=>db.query(insertOutsider),true),{code:'42501'});
 await assert.rejects(forTenant(ctx(a),db=>db.query("INSERT INTO order_items VALUES ('test-company-b','B-ONLY',2,'P01',1,1)"),true),{code:'42501'});
 console.log('PASS data matrix: all ten protected tables, runtime staging denied, outsider writes rejected');
 // Check scope reset inside the same session, not merely new connections.
 const raw=new pg.Client({connectionString:runtimeUrl});await raw.connect();
 try{
  assert.equal((await raw.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,0);
  await raw.query('BEGIN');await raw.query("SELECT set_config('app.tenant_id',$1,true)",[a]);assert.equal((await raw.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,48);await raw.query('COMMIT');
  assert.equal((await raw.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,0);
  // Planted bug: query outside forTenant cannot see the otherwise populated company.
  const broken=await listOrders(raw,a,{...period,limit:7});
  assert.throws(()=>assert.ok(broken.orders.length>0));console.log('PASS planted outside-transaction bug caught by expected positive result');
 }finally{await raw.end();}
 // Test write succeeds at current catalog price; invalid product and post-insert failure roll back.
 const valid={customerId:'C01',orderDate:'2026-12-30',items:[{productId:'P01',quantity:2},{productId:'P02',quantity:1}]};
 const created=await forTenant(ctx(a),(db,org)=>createOrder(db,org,valid),true);assert.equal(created.total,'2650.00');
 assert.equal((await forTenant(ctx(a),(db,org)=>summary(db,org,{...period,groupBy:'month',limit:12}))).totals.orders,49);
 await assert.rejects(forTenant(ctx(a),(db,org)=>createOrder(db,org,{...valid,items:[{productId:'MISSING',quantity:1}]}),true),/not found/);
 await assert.rejects(forTenant(ctx(a),async(db,org)=>{await createOrder(db,org,valid);throw Error('simulated failure after write')},true),/simulated failure/);
 assert.equal((await forTenant(ctx(a),(db,org)=>summary(db,org,{...period,groupBy:'month',limit:12}))).totals.orders,49);
 assert.equal((await forTenant(ctx(b),(db,org)=>summary(db,org,{...period,groupBy:'month',limit:12}))).totals.orders,49);
 console.log('PASS atomic create_order, copied catalog price, missing product and rollback after write');
 // Plant and remove weakened WITH CHECK only on this disposable local Postgres cluster.
 await client.query('ALTER POLICY company_rows ON orders WITH CHECK (true)');
 try{
  await assert.rejects(assert.rejects(forTenant(ctx(a),async db=>{await db.query(insertOutsider);throw Error("planted cross-company insert succeeded");},true),{code:'42501'}),{code:'ERR_ASSERTION'});
  console.log('PASS planted permissive WITH CHECK caught by rejected-write assertion');
 }finally{await client.query("ALTER POLICY company_rows ON orders WITH CHECK (org_id=current_setting('app.tenant_id',true))");}
 await assert.rejects(forTenant(ctx(a),db=>db.query(insertOutsider),true),{code:'42501'});
 // Planted missing app WHERE: RLS matrix still hides B; bypass-only test catches B marker.
 const unsafe=listQuery.replace('WHERE o.org_id=$1','WHERE $1::text IS NOT NULL');
 const args=[a,period.startDate,period.endDate,null,null,null,null,100];
 assert.ok(!(await forTenant(ctx(a),db=>db.query(unsafe,args))).rows.some(r=>r.order_id==='B-ONLY'));
 assert.ok((await client.query(unsafe,args)).rows.some(r=>r.order_id==='B-ONLY'));
 assert.ok(!(await client.query(listQuery,args)).rows.some(r=>r.order_id==='B-ONLY'));
 console.log('PASS missing company filter masked by RLS but caught by bypass query check; original query passes');
 for(const groupBy of ['month','product','customer']){
  const params={...period,groupBy,limit:50};
  assert.deepEqual(await summary(client,a,params),await forTenant(ctx(a),(db,org)=>summary(db,org,params)));
 }
 assert.equal((await client.query(customerQuery,[a,'C01'])).rowCount,1);
 assert.equal((await client.query(productsQuery,[a,['P01','P02']])).rowCount,2);
 assert.match(orderInsert,/INSERT INTO orders\(org_id,/);assert.match(itemInsert,/INSERT INTO order_items\(org_id,/);
 await client.query('BEGIN');
 try{
  const trial=await createOrder(client,a,valid);
  const direct=(await client.query('SELECT org_id FROM orders WHERE order_id=$1',[trial.orderId])).rows;
  assert.deepEqual(direct,[{org_id:a}]);
  assert.deepEqual((await client.query('SELECT DISTINCT org_id FROM order_items WHERE order_id=$1',[trial.orderId])).rows,[{org_id:a}]);
 }finally{await client.query('ROLLBACK');}
 console.log('PASS bypass-role checks for summary, lookup, and explicit tenant inserts; disposable transaction rolled back');
 // Step07 settings cannot be read or written by another tenant even without a WHERE filter.
 await forTenant(ctx(a),(db,org)=>writeSettings(db,org,{currency:'PKR',fiscalYearStart:1,salesThreshold:125}),true);
 await forTenant(ctx(b),(db,org)=>writeSettings(db,org,{currency:'USD',fiscalYearStart:7,salesThreshold:500}),true);
 assert.equal((await forTenant(ctx(a),(db,org)=>readSettings(db,org))).salesThreshold,125);
 assert.equal((await forTenant(ctx(b),(db,org)=>readSettings(db,org))).salesThreshold,500);
 await forTenant(ctx(a),async db=>assert.deepEqual((await db.query("SELECT org_id FROM company_settings")).rows,[{org_id:a}]));
 await assert.rejects(forTenant(ctx(a),db=>db.query("INSERT INTO company_settings VALUES ($1,'PKR',1,0)",[b]),true),{code:'42501'});
 assert.equal((await forTenant(ctx(a),db=>db.query("UPDATE company_settings SET sales_threshold=0 WHERE org_id=$1",[b]),true)).rowCount,0);
 assert.equal((await forTenant(ctx(b),(db,org)=>readSettings(db,org))).salesThreshold,500);
 assert.equal((await client.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='company_settings'::regclass")).rows[0].relforcerowsecurity,true);
 await assert.rejects(forTenant(ctx(a),(db,org)=>getOrder(db,org,'B-ONLY')),/Order not found/);
 assert.equal((await forTenant(ctx(b),(db,org)=>getOrder(db,org,'B-ONLY'))).order.order_id,'B-ONLY');
 console.log('PASS settings forced RLS, unfiltered query scope, cross-company write refusal and guessed order ID');
 // A separate actual database, migrated and populated for the enterprise context.
 await client.query('CREATE DATABASE enterprise_test');
 const enterpriseOwnerUrl=new URL(url);enterpriseOwnerUrl.pathname='/enterprise_test';
 const enterpriseRuntimeUrl=new URL(runtimeUrl);enterpriseRuntimeUrl.pathname='/enterprise_test';
 runOn(enterpriseOwnerUrl.href,'./migrate.mjs');runOn(enterpriseOwnerUrl.href,'./seed-company.mjs','test-enterprise');
 const bindings={HYPERDRIVE:{connectionString:runtimeUrl},ENTERPRISE_HYPERDRIVE:{connectionString:enterpriseRuntimeUrl.href}};
 const sharedCtx={orgId:a,userId:'alice',role:'admin',tier:'shared',bindingName:'HYPERDRIVE'};
 const enterpriseCtx={orgId:'test-enterprise',userId:'carol',role:'admin',tier:'enterprise',bindingName:'ENTERPRISE_HYPERDRIVE'};
 assert.equal(await withTenant(bindings,sharedCtx,async db=>(await db.query('SELECT current_database() AS db')).rows[0].db),'postgres');
 assert.equal(await withTenant(bindings,enterpriseCtx,async db=>(await db.query('SELECT current_database() AS db')).rows[0].db),'enterprise_test');
 const enterpriseOrder=await withTenant(bindings,enterpriseCtx,(db,org)=>createOrder(db,org,valid),true);
 await assert.rejects(withTenant(bindings,sharedCtx,(db,org)=>getOrder(db,org,enterpriseOrder.orderId)),/Order not found/);
 assert.equal((await withTenant(bindings,enterpriseCtx,(db,org)=>getOrder(db,org,enterpriseOrder.orderId))).order.order_id,enterpriseOrder.orderId);
 await withTenant(bindings,enterpriseCtx,(db,org)=>writeSettings(db,org,{currency:'EUR',fiscalYearStart:3,salesThreshold:999}),true);
 assert.equal((await withTenant(bindings,sharedCtx,(db,org)=>readSettings(db,org))).salesThreshold,125);
 assert.equal((await withTenant(bindings,enterpriseCtx,(db,org)=>readSettings(db,org))).salesThreshold,999);
 assert.equal((await withTenant(bindings,sharedCtx,(db,org)=>summary(db,org,{...period,groupBy:'month',limit:12}))).totals.orders,49);
 assert.equal((await withTenant(bindings,enterpriseCtx,(db,org)=>summary(db,org,{...period,groupBy:'month',limit:12}))).totals.orders,49);
 console.log('PASS routed shared and dedicated physical databases, unique enterprise order inaccessible from shared, independent settings and sales');
 console.log('All real Postgres checks passed.');
}finally{
 if(client)await client.end();
 if(started)await postgres.stop();
 await rm(dir,{recursive:true,force:true});
}
