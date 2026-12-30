// Company and user come only from verified token claims. D1 supplies current membership and tier.
const SAFE_ID=/^[a-zA-Z0-9_-]{1,128}$/;
export type Principal=Readonly<{userId:string;orgId:string;role:string}>;
export type TenantContext=Principal & Readonly<{tier:"shared"|"enterprise";bindingName:"HYPERDRIVE"|"ENTERPRISE_HYPERDRIVE"}>;
export type TenantEnvelope=Readonly<{orgId:string;userId:string;requestId:string}>;
export async function findMembership(db:D1Database,userId:unknown,orgId:unknown):Promise<Principal|null>{
 if(typeof userId!=="string"||typeof orgId!=="string"||!SAFE_ID.test(userId)||!SAFE_ID.test(orgId))return null;
 const row=await db.prepare('SELECT role FROM member WHERE "userId"=? AND "organizationId"=?').bind(userId,orgId).first<{role:string}>();
 return row&&typeof row.role==="string"?Object.freeze({userId,orgId,role:row.role}):null;
}
export async function resolveTenant(db:D1Database,userId:unknown,orgId:unknown):Promise<TenantContext|null>{
 const p=await findMembership(db,userId,orgId);
 if(!p)return null;
 // One-time registration is safe only for a real membership, and never overwrites provisioned tier.
 await db.prepare(`INSERT OR IGNORE INTO tenants(org_id,tier,binding_name)
 SELECT "organizationId",'shared','HYPERDRIVE' FROM member WHERE "userId"=? AND "organizationId"=?`).bind(p.userId,p.orgId).run();
 const row=await db.prepare(`SELECT m.role,t.tier,t.binding_name FROM member m JOIN tenants t ON t.org_id=m."organizationId"
 WHERE m."userId"=? AND m."organizationId"=?`).bind(p.userId,p.orgId).first<{role:string;tier:string;binding_name:string}>();
 if(!row)return null;
 if(row.tier==="shared"&&row.binding_name==="HYPERDRIVE")return Object.freeze({...p,role:row.role,tier:"shared",bindingName:"HYPERDRIVE"});
 if(row.tier==="enterprise"&&row.binding_name==="ENTERPRISE_HYPERDRIVE")return Object.freeze({...p,role:row.role,tier:"enterprise",bindingName:"ENTERPRISE_HYPERDRIVE"});
 return null; // Fail closed; no fallback to shared if misconfigured.
}
export function isCompanyAdmin(principal:Principal):boolean{
 return principal.role.split(",").map(r=>r.trim()).some(r=>r==="admin"||r==="owner");
}
export function tenantKey(ctx:Pick<Principal,"orgId">,...parts:string[]):string{
 if(!SAFE_ID.test(ctx.orgId)||parts.some(p=>!SAFE_ID.test(p)))throw new Error("Invalid tenant key component");
 return ["org",ctx.orgId,...parts].join(":");
}
export function tenantObjectName(ctx:Pick<Principal,"orgId">,...parts:string[]):string{return tenantKey(ctx,...parts);}
export function tenantEnvelope(ctx:Principal,requestId:string):TenantEnvelope{
 if(!SAFE_ID.test(ctx.orgId)||!SAFE_ID.test(ctx.userId)||!SAFE_ID.test(requestId))throw new Error("Invalid envelope identifier");
 return Object.freeze({orgId:ctx.orgId,userId:ctx.userId,requestId});
}
