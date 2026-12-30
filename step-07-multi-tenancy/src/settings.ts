import {z} from "zod";
import type pg from "pg";
import {tenantKey,isCompanyAdmin,type TenantContext} from "./tenant.ts";
import {UserError} from "./production.ts";
export const settingsSchema=z.object({currency:z.enum(["PKR","USD","EUR","GBP","SAR","AED"]),fiscalYearStart:z.number().int().min(1).max(12),salesThreshold:z.number().min(0).max(999999999999.99).refine(n=>Math.abs(n*100-Math.round(n*100))<0.001,"Use at most two decimal places")}).strict();
export type Settings=z.infer<typeof settingsSchema>;
export const defaultSettings:Settings={currency:"PKR",fiscalYearStart:1,salesThreshold:0};
export function requireAdmin(ctx:TenantContext){if(!isCompanyAdmin(ctx))throw new UserError("403 Forbidden: only company administrators can make this change.");}
export async function readSettings(db:pg.Client,org:string):Promise<Settings>{
 const r=await db.query('SELECT currency,fiscal_year_start AS "fiscalYearStart",sales_threshold::float8 AS "salesThreshold" FROM company_settings WHERE org_id=$1',[org]);
 return settingsSchema.parse(r.rows[0]??defaultSettings);
}
export async function writeSettings(db:pg.Client,org:string,value:Settings):Promise<Settings>{
 const v=settingsSchema.parse(value);
 await db.query("INSERT INTO company_settings(org_id,currency,fiscal_year_start,sales_threshold) VALUES($1,$2,$3,$4) ON CONFLICT(org_id) DO UPDATE SET currency=EXCLUDED.currency,fiscal_year_start=EXCLUDED.fiscal_year_start,sales_threshold=EXCLUDED.sales_threshold",[org,v.currency,v.fiscalYearStart,v.salesThreshold.toFixed(2)]);
 return v;
}
export async function cachedSettings(kv:KVNamespace,ctx:TenantContext,load:()=>Promise<Settings>):Promise<Settings>{
 const key=tenantKey(ctx,"settings");
 try{
  const hit=settingsSchema.safeParse(await kv.get(key,"json"));
  if(hit.success)return hit.data;
 }catch{ /* KV failure is a cache miss */ }
 const v=await load();
 try{await kv.put(key,JSON.stringify(v),{expirationTtl:60});}catch{/* Never turn stale cache into authority. */}
 return v;
}
export async function invalidateSettings(kv:KVNamespace,ctx:TenantContext){
 try{await kv.delete(tenantKey(ctx,"settings"));}catch{/* TTL bounds staleness for this non-authoritative preference. */}
}
