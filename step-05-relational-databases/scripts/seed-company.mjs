import pg from 'pg';
const org=process.argv[2];
if(!org||! /^[a-zA-Z0-9_-]{1,128}$/.test(org)||org==='demo-company') throw new Error('Provide your verified Step 05 company ID.');
if(!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in ignored .dev.vars for this branch.');
const c=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:10000});
c.on('error',()=>console.error('Seed database connection interrupted.'));
await c.connect();
try {
 await c.query('BEGIN');
 const tables=[
 ['staging.flat_sales','source_row,order_id,order_date,customer_id,customer_name,customer_email,customer_city,product_ids,product_names,category_ids,category_names,quantities,catalog_prices,sale_prices'],
 ['customers','customer_id,name,email,city'],['categories','category_id,name'],
 ['products','product_id,name,category_id,catalog_price'],['orders','order_id,customer_id,order_date'],
 ['order_items','order_id,line_no,product_id,quantity,unit_price']
 ];
 for(const [t,cols] of tables) await c.query(`INSERT INTO ${t}(org_id,${cols}) SELECT $1,${cols} FROM ${t} WHERE org_id='demo-company' ON CONFLICT DO NOTHING`,[org]);
 await c.query('COMMIT');
 console.log('Fictional demo sales seeded for the chosen company.');
}catch(e){await c.query('ROLLBACK');throw e;}finally{await c.end();}
