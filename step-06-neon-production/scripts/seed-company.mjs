import pg from 'pg';
const org=process.argv[2];
if(!org||! /^[a-zA-Z0-9_-]{1,128}$/.test(org)||org==='demo-company') throw new Error('Provide your verified Step 05 company ID.');
if(!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in ignored .dev.vars for this branch.');
const c=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:10000});
c.on('error',()=>console.error('Seed database connection interrupted.'));
await c.connect();
try {
 await c.query('BEGIN');
 await c.query('SET LOCAL ROLE stockroom_step06_owner');
 await c.query("SELECT set_config('app.tenant_id',$1,true)",['demo-company']);
 const tables=[
 ['staging.flat_sales','source_row,order_id,order_date,customer_id,customer_name,customer_email,customer_city,product_ids,product_names,category_ids,category_names,quantities,catalog_prices,sale_prices'],
 ['staging.sales_1nf','order_id,line_no,order_date,customer_id,customer_name,customer_email,customer_city,product_id,product_name,category_id,category_name,quantity,catalog_price,unit_price'],
 ['staging.orders_2nf','order_id,order_date,customer_id,customer_name,customer_email,customer_city'],
 ['staging.products_2nf','product_id,product_name,category_id,category_name,catalog_price'],
 ['staging.items_2nf','order_id,line_no,product_id,quantity,unit_price'],
 ['customers','customer_id,name,email,city'],['categories','category_id,name'],
 ['products','product_id,name,category_id,catalog_price'],['orders','order_id,customer_id,order_date'],
 ['order_items','order_id,line_no,product_id,quantity,unit_price']
 ];
 // Read fixture under its policy, then change company for the destination.
 const fixture=[];
 for(const [t,cols] of tables){
   const data=await c.query(`SELECT ${cols} FROM ${t} WHERE org_id=$1`,["demo-company"]);
   fixture.push([t,cols,data.rows]);
 }
 await c.query("SELECT set_config('app.tenant_id',$1,true)",[org]);
 for(const [t,cols,rows] of fixture){
   const fields=cols.split(",");
   const params=fields.map((_,n)=>"$"+(n+2)).join(",");
   for(const row of rows)await c.query(`INSERT INTO ${t}(org_id,${cols}) VALUES ($1,${params}) ON CONFLICT DO NOTHING`,[org,...fields.map(f=>row[f])]);
 }
 await c.query('COMMIT');
 console.log('Fictional demo sales seeded for the chosen company.');
}catch(e){await c.query('ROLLBACK');throw e;}finally{await c.end();}
