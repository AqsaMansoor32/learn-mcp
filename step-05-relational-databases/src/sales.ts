import pg from "pg";
export const businessQuestions = [
  "monthly_revenue", "top_products", "best_customers", "revenue_by_category",
  "orders_by_month", "average_order_value", "revenue_by_city",
  "units_by_product", "repeat_customers", "sales_summary",
] as const;
export type BusinessQuestion = typeof businessQuestions[number];
export const schemaDescription = {
  tables: [
    { name: "customers", columns: ["org_id","customer_id","name","email","city"], primaryKey: ["org_id","customer_id"], foreignKeys: [], unique: ["org_id,email"] },
    { name: "categories", columns: ["org_id","category_id","name"], primaryKey: ["org_id","category_id"], foreignKeys: [], unique: ["org_id,name"] },
    { name: "products", columns: ["org_id","product_id","name","category_id","catalog_price"], primaryKey: ["org_id","product_id"], foreignKeys: ["(org_id,category_id) -> categories"], unique: [] },
    { name: "orders", columns: ["org_id","order_id","customer_id","order_date"], primaryKey: ["org_id","order_id"], foreignKeys: ["(org_id,customer_id) -> customers"], unique: [] },
    { name: "order_items", columns: ["org_id","order_id","line_no","product_id","quantity","unit_price"], primaryKey: ["org_id","order_id","line_no"], foreignKeys: ["(org_id,order_id) -> orders","(org_id,product_id) -> products"], unique: [] }
  ],
  explanation: "Customers and categories store current details once. Products link to categories; orders link to customers; order_items link orders to products and preserve the historical unit_price. Every key includes the verified company ID."
};
const base = `WITH args AS (SELECT $1::text AS org_id,$2::date AS start_date,$3::date AS end_date,$4::int AS max_rows),
 lines AS (
 SELECT o.order_id,o.order_date,c.customer_id,c.name AS customer,c.city,
 p.product_id,p.name AS product,cat.name AS category,
 i.quantity, i.unit_price, i.quantity*i.unit_price AS revenue
 FROM args a JOIN orders o ON o.org_id=a.org_id
 JOIN order_items i ON i.org_id=o.org_id AND i.order_id=o.order_id
 JOIN customers c ON c.org_id=o.org_id AND c.customer_id=o.customer_id
 JOIN products p ON p.org_id=i.org_id AND p.product_id=i.product_id
 JOIN categories cat ON cat.org_id=p.org_id AND cat.category_id=p.category_id
 WHERE o.order_date>=a.start_date AND o.order_date<a.end_date
 )`;
export const queries: Record<BusinessQuestion,string> = {
 monthly_revenue: base+` SELECT to_char(order_date,'YYYY-MM') AS month,sum(revenue)::text AS revenue FROM lines GROUP BY 1 ORDER BY 1`,
 top_products: base+` SELECT product_id,product,sum(revenue)::text AS revenue FROM lines GROUP BY 1,2 ORDER BY sum(revenue) DESC,product_id LIMIT (SELECT max_rows FROM args)`,
 best_customers: base+` SELECT customer_id,customer,sum(revenue)::text AS revenue FROM lines GROUP BY 1,2 ORDER BY sum(revenue) DESC,customer_id LIMIT (SELECT max_rows FROM args)`,
 revenue_by_category: base+` SELECT category,sum(revenue)::text AS revenue FROM lines GROUP BY 1 ORDER BY sum(revenue) DESC,category LIMIT (SELECT max_rows FROM args)`,
 orders_by_month: base+` SELECT to_char(order_date,'YYYY-MM') AS month,count(DISTINCT order_id)::int AS orders FROM lines GROUP BY 1 ORDER BY 1`,
 average_order_value: base+` SELECT coalesce(round(sum(revenue)/nullif(count(DISTINCT order_id),0),2),0)::text AS average_order_value,count(DISTINCT order_id)::int AS orders FROM lines`,
 revenue_by_city: base+` SELECT city,sum(revenue)::text AS revenue FROM lines GROUP BY 1 ORDER BY sum(revenue) DESC,city LIMIT (SELECT max_rows FROM args)`,
 units_by_product: base+` SELECT product_id,product,sum(quantity)::int AS units FROM lines GROUP BY 1,2 ORDER BY sum(quantity) DESC,product_id LIMIT (SELECT max_rows FROM args)`,
 repeat_customers: base+` SELECT customer_id,customer,count(DISTINCT order_id)::int AS orders FROM lines GROUP BY 1,2 HAVING count(DISTINCT order_id)>1 ORDER BY count(DISTINCT order_id) DESC,customer_id LIMIT (SELECT max_rows FROM args)`,
 sales_summary: base+` SELECT count(DISTINCT order_id)::int AS orders,count(DISTINCT customer_id)::int AS customers,coalesce(sum(quantity),0)::int AS units,coalesce(sum(revenue),0)::text AS revenue FROM lines`,
};
export async function withReadOnly<T>(url:string,fn:(db:pg.Client)=>Promise<T>):Promise<T>{
 const db=new pg.Client({connectionString:url,connectionTimeoutMillis:5000});
 db.on("error",()=>console.error("Sales database connection interrupted"));
 await db.connect();
 try{
  await db.query("BEGIN READ ONLY");
  await db.query("SET LOCAL statement_timeout = '5s'");
  const result=await fn(db);
  await db.query("COMMIT");
  return result;
 }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e;}
 finally{await db.end();}
}
export async function answer(db:pg.Client,orgId:string,question:BusinessQuestion,start:string,end:string,limit:number){
 return (await db.query(queries[question],[orgId,start,end,limit])).rows;
}
export async function compare(db:pg.Client,orgId:string,start:string,end:string){
 // Run the same city-revenue question against the original packed sheet and 3NF.
 const flat = await db.query(`SELECT f.customer_city AS city, sum(u.qty::integer*u.price::numeric)::text AS revenue
 FROM staging.flat_sales f CROSS JOIN LATERAL unnest(string_to_array(f.quantities,'|'),string_to_array(f.sale_prices,'|')) AS u(qty,price)
 WHERE f.org_id=$1 AND f.order_date >= $2::date AND f.order_date < $3::date
 GROUP BY f.customer_city ORDER BY f.customer_city`,[orgId,start,end]);
 const normalized = await answer(db,orgId,"revenue_by_city",start,end,50);
 const anomalies=await db.query(`SELECT f.customer_id,max(f.customer_name) AS customer,string_agg(DISTINCT f.customer_city,', ' ORDER BY f.customer_city) AS old_cities,c.city AS current_city
 FROM staging.flat_sales f JOIN customers c ON c.org_id=f.org_id AND c.customer_id=f.customer_id
 WHERE f.org_id=$1 AND f.order_date >= $2::date AND f.order_date < $3::date
 GROUP BY f.customer_id,c.city HAVING count(DISTINCT f.customer_city)>1 ORDER BY f.customer_id`,[orgId,start,end]);
 const packed=await db.query(`SELECT count(*)::int AS flat_rows,count(*) FILTER (WHERE position('|' in product_ids)>0)::int AS packed_rows
 FROM staging.flat_sales WHERE org_id=$1 AND order_date >=$2::date AND order_date<$3::date`,[orgId,start,end]);
 return {flat:flat.rows,normalized,cityConflicts:anomalies.rows,spreadsheet:packed.rows[0],
 explanation:"The original sheet stores customer cities on every sale and may disagree. 3NF stores the current city once, using the latest dated record in this fictional fixture. Both reports sum the same historical sale prices; the grouped city totals can differ. A new customer needs no order in 3NF, and deleting its last order does not delete its customer record."};
}
