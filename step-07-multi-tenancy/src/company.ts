import {type TenantContext} from "./tenant";
import {requireAdmin} from "./settings";
import {UserError} from "./production";
import type {createAuth} from "./auth";
type Auth=ReturnType<typeof createAuth>;
export async function companies(db:D1Database,ctx:TenantContext){
 const r=await db.prepare('SELECT o.name, m.role, CASE WHEN o.id=? THEN 1 ELSE 0 END AS active FROM member m JOIN organization o ON o.id=m."organizationId" WHERE m."userId"=? ORDER BY o.name LIMIT 100').bind(ctx.orgId,ctx.userId).all<{name:string;role:string;active:number}>();
 return {companies:r.results.map(c=>({...c,active:!!c.active})),instruction:"Reconnect and choose the other company. This token always speaks for the current company."};
}
// Use Better Auth's actual database adapter; OAuth token is not a browser session.
// Invite only ordinary members. A signed-in, verified matching email must accept.
export async function inviteMember(auth:Auth,ctx:TenantContext,email:string){
 requireAdmin(ctx);
 const adapter=(await auth.$context).adapter;
 const normalized=email.trim().toLowerCase();
 const user=await adapter.findOne<{id:string}>({model:"user",where:[{field:"email",value:normalized}]});
 if(user&&await adapter.findOne({model:"member",where:[{field:"organizationId",value:ctx.orgId},{field:"userId",value:user.id}]}))throw new UserError("This person is already a member.");
 const existing=await adapter.findOne<{id:string;expiresAt:Date}>({model:"invitation",where:[{field:"organizationId",value:ctx.orgId},{field:"email",value:normalized},{field:"status",value:"pending"}]});
 if(existing&&new Date(existing.expiresAt)>new Date())return {invitationId:existing.id,status:"pending",instruction:"Share this invitation code privately with the recipient. No email is sent."};
 const invite=await adapter.create<{id:string;organizationId:string;email:string;role:string;status:string;expiresAt:Date;createdAt:Date;inviterId:string}>({model:"invitation",data:{organizationId:ctx.orgId,email:normalized,role:"member",status:"pending",expiresAt:new Date(Date.now()+86400000),createdAt:new Date(),inviterId:ctx.userId}});
 return {invitationId:invite.id,status:"pending",instruction:"Share this invitation code privately with the recipient. They must sign in with the matching verified email and accept at /accept-invitation. No email is sent."};
}
export async function removeMember(auth:Auth,ctx:TenantContext,email:string){
 requireAdmin(ctx);
 const adapter=(await auth.$context).adapter;
 const target=await adapter.findOne<{id:string}>({model:"user",where:[{field:"email",value:email.trim().toLowerCase()}]});
 if(!target||target.id===ctx.userId)throw new UserError("Ordinary company member not found. Cannot remove yourself or an administrator.");
 const where=[{field:"organizationId",value:ctx.orgId},{field:"userId",value:target.id},{field:"role",value:"member"}];
 const removed=await adapter.deleteMany({model:"member",where});
 if(!removed)throw new UserError("Ordinary company member not found. Cannot remove yourself or an administrator.");
 return {removed:true,message:"Membership removed. Existing tokens are refused on the next request."};
}
