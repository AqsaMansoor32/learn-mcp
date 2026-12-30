import pg from "pg";
import type { Principal } from "./tenant";
export type TenantContext = { url: string; principal: Pick<Principal,"orgId"> };
export class UserError extends Error {}
const safeId=/^[a-zA-Z0-9_-]{1,128}$/;
export async function forTenant<T>(ctx:TenantContext, fn:(db:pg.Client,orgId:string)=>Promise<T>,write=false):Promise<T>{
 const org=ctx.principal.orgId;
 if(!safeId.test(org))throw new UserError("Invalid company context.");
 const db=new pg.Client({connectionString:ctx.url,connectionTimeoutMillis:5000});
 db.on("error",()=>console.error("Database connection interrupted"));
 try{
  await db.connect();
  await db.query(write?"BEGIN":"BEGIN READ ONLY");
  await db.query("SET LOCAL statement_timeout='5s'");
  await db.query("SELECT set_config('app.tenant_id',$1,true)",[org]);
  const result=await fn(db,org);
  await db.query("COMMIT");
  return result;
 }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e;}
 finally{await db.end().catch(()=>{});}
}
type Period={startDate:string;endDate:string};
export type ListInput=Period & {customerId?:string;productId?:string;limit:number;cursor?:string};
export type SummaryInput=Period & {groupBy:"month"|"product"|"customer";limit:number};
export type CreateInput={customerId:string;orderDate:string;items:{productId:string;quantity:number}[]};
export function checkPeriod(a:Period){if(a.startDate>=a.endDate||Date.parse(a.endDate)-Date.parse(a.startDate)>3660*86400000)throw new UserError("Choose a valid date range of at most ten years.");}
export function parseCursor(cursor?:string):[string|null,string|null]{
 if(!cursor)return [null,null];
 try{
  const o=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));
  if(!Array.isArray(o)||o.length!==2||typeof o[0]!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(o[0])||!Number.isFinite(Date.parse(o[0]))||typeof o[1]!=="string"||!safeId.test(o[1]))throw Error();
  return [o[0],o[1]];
 }catch{throw new UserError("Invalid cursor. Start from the first page.");}
}
export const listQuery=`SELECT o.order_id, o.order_date::text AS order_date, c.customer_id,c.name AS customer,
 (SELECT count(*)::int FROM order_items i WHERE i.org_id=$1 AND i.org_id=o.org_id AND i.order_id=o.order_id) AS line_count,
 (SELECT coalesce(sum(i.quantity*i.unit_price),0)::text FROM order_items i WHERE i.org_id=$1 AND i.org_id=o.org_id AND i.order_id=o.order_id) AS total
 FROM orders o JOIN customers c ON c.org_id=o.org_id AND c.customer_id=o.customer_id
 WHERE o.org_id=$1 AND o.order_date >= $2::date AND o.order_date < $3::date
 AND ($4::text IS NULL OR o.customer_id=$4) AND ($5::text IS NULL OR EXISTS
 (SELECT 1 FROM order_items i WHERE i.org_id=$1 AND i.org_id=o.org_id AND i.order_id=o.order_id AND i.product_id=$5))
 AND ($6::date IS NULL OR (o.order_date,o.order_id)<($6::date,$7::text))
 ORDER BY o.order_date DESC,o.order_id DESC LIMIT $8`;
export const listOrders=async(db:pg.Client,org:string,a:ListInput)=>{
 checkPeriod(a);const [d,id]=parseCursor(a.cursor);
 const {rows}=await db.query(listQuery,[org,a.startDate,a.endDate,a.customerId??null,a.productId??null,d,id,a.limit+1]);
 const more=rows.length>a.limit;const page=rows.slice(0,a.limit);const last=page.at(-1);
 return {orders:page,nextCursor:more&&last?Buffer.from(JSON.stringify([last.order_date,last.order_id])).toString("base64url"):null,currency:"PKR",count:page.length};
};
const base=`WITH lines AS (
 SELECT o.order_date,o.order_id,c.customer_id,c.name AS customer,p.product_id,p.name AS product,i.quantity,i.quantity*i.unit_price AS revenue
 FROM orders o JOIN order_items i ON i.org_id=o.org_id AND i.order_id=o.order_id
 JOIN customers c ON c.org_id=o.org_id AND c.customer_id=o.customer_id
 JOIN products p ON p.org_id=i.org_id AND p.product_id=i.product_id 
 WHERE o.org_id=$1 AND o.order_date >= $2::date AND o.order_date < $3::date)`;
export const summaryQueries={
 month:base+` SELECT to_char(order_date,'YYYY-MM') AS month, count(DISTINCT order_id)::int AS orders, sum(quantity)::int AS units, sum(revenue)::text AS revenue FROM lines GROUP BY 1 ORDER BY 1 LIMIT $4`,
 product:base+` SELECT product_id,product,count(DISTINCT order_id)::int AS orders,sum(quantity)::int AS units,sum(revenue)::text AS revenue FROM lines GROUP BY 1,2 ORDER BY sum(revenue) DESC,product_id LIMIT $4`,
 customer:base+` SELECT customer_id,customer,count(DISTINCT order_id)::int AS orders,sum(quantity)::int AS units,sum(revenue)::text AS revenue FROM lines GROUP BY 1,2 ORDER BY sum(revenue) DESC,customer_id LIMIT $4`
};
export const totalQuery=base+` SELECT count(DISTINCT order_id)::int AS orders,coalesce(sum(quantity),0)::int AS units,coalesce(sum(revenue),0)::text AS revenue FROM lines`;
export async function summary(db:pg.Client,org:string,a:SummaryInput){
 checkPeriod(a);const params=[org,a.startDate,a.endDate];
 const total=await db.query(totalQuery,params);
 const groups=await db.query(summaryQueries[a.groupBy],[...params,a.limit+1]);
 return {groupBy:a.groupBy,currency:"PKR",totals:total.rows[0],groups:groups.rows.slice(0,a.limit),truncated:groups.rows.length>a.limit};
}
export const customerQuery="SELECT customer_id FROM customers WHERE org_id=$1 AND customer_id=$2";
export const productsQuery="SELECT product_id,catalog_price::text AS price FROM products WHERE org_id=$1 AND product_id=ANY($2::text[])";
export const orderInsert="INSERT INTO orders(org_id,order_id,customer_id,order_date) VALUES($1,$2,$3,$4::date)";
export const itemInsert="INSERT INTO order_items(org_id,order_id,line_no,product_id,quantity,unit_price) VALUES($1,$2,$3,$4,$5,$6::numeric)";
export async function createOrder(db:pg.Client,org:string,a:CreateInput){
 if(new Set(a.items.map(i=>i.productId)).size!==a.items.length)throw new UserError("Use each product once and combine quantities.");
 const customer=await db.query(customerQuery,[org,a.customerId]);
 const products=await db.query(productsQuery,[org,a.items.map(i=>i.productId)]);
 if(customer.rowCount!==1||products.rowCount!==a.items.length)throw new UserError("Customer or product not found. Check the IDs and try again.");
 const prices=new Map(products.rows.map(p=>[p.product_id,p.price]));
 const id="ORD-"+crypto.randomUUID();
 await db.query(orderInsert,[org,id,a.customerId,a.orderDate]);
 for(const [idx,item] of a.items.entries()){
  await db.query(itemInsert,[org,id,idx+1,item.productId,item.quantity,prices.get(item.productId)]);
 }
 const total=await db.query("SELECT sum(quantity*unit_price)::text AS total FROM order_items WHERE org_id=$1 AND order_id=$2",[org,id]);
 return {orderId:id,orderDate:a.orderDate,customerId:a.customerId,items:a.items.map(i=>({...i,unitPrice:prices.get(i.productId)})),total:total.rows[0].total,currency:"PKR"};
}
export async function getOrder(db:pg.Client,org:string,orderId:string){
 const order=await db.query("SELECT o.order_id,o.order_date::text,c.name AS customer FROM orders o JOIN customers c ON c.org_id=o.org_id AND c.customer_id=o.customer_id WHERE o.org_id=$1 AND o.order_id=$2",[org,orderId]);
 if(order.rowCount!==1)throw new UserError("Order not found. List your company's orders to find a valid ID.");
 const lines=await db.query("SELECT i.line_no,i.product_id,p.name AS product,i.quantity,i.unit_price::text FROM order_items i JOIN products p ON p.org_id=i.org_id AND p.product_id=i.product_id WHERE i.org_id=$1 AND i.order_id=$2 ORDER BY i.line_no LIMIT 100",[org,orderId]);
 return {order:order.rows[0],items:lines.rows,currency:"PKR"};
}
