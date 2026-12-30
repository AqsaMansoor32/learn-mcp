import type { TenantContext } from "./tenant.ts";
import { forTenant, UserError } from "./production.ts";
import type pg from "pg";
type Bindings={HYPERDRIVE:Pick<Hyperdrive,"connectionString">;ENTERPRISE_HYPERDRIVE:Pick<Hyperdrive,"connectionString">};
export function routeDatabase(env:Bindings,ctx:TenantContext){
 if(ctx.tier==="shared"&&ctx.bindingName==="HYPERDRIVE")return {principal:ctx,url:env.HYPERDRIVE.connectionString};
 if(ctx.tier==="enterprise"&&ctx.bindingName==="ENTERPRISE_HYPERDRIVE")return {principal:ctx,url:env.ENTERPRISE_HYPERDRIVE.connectionString};
 throw new UserError("Company database is not configured.");
}
export function withTenant<T>(env:Bindings,ctx:TenantContext,fn:(db:pg.Client,org:string)=>Promise<T>,write=false){
 return forTenant(routeDatabase(env,ctx),fn,write);
}
