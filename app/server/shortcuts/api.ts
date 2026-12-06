import {confirmedOwner,siteOrigins} from '../localAccess'
import {actions,validAction,validate} from './actions'
interface Statement {
 bind(...values:unknown[]):Statement
 first<T=Record<string,unknown>>():Promise<T|null>
 all<T=Record<string,unknown>>():Promise<{results:T[]}>
 run():Promise<{meta:{changes:number}}>
}
export interface ShortcutsEnv {
 SHORTCUTS_DB:{prepare(sql:string):Statement}
 SUPABASE_URL:string
 SUPABASE_ANON_KEY:string
 SHORTCUTS_BRIDGE_KEY:string
 SHORTCUTS_BRIDGE_OWNER:string
}
const headers={'Cache-Control':'private, no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers})
const messages:Record<string,string>={unauthorized:'Dein Kurzbefehle-Zugang ist ungültig oder abgelaufen.',forbidden:'Diese Aktion ist für deinen Zugang nicht freigegeben.',bridge_offline:'Dein Mac ist gerade nicht verbunden.',unsupported:'Diese Aktion ist am Gerät nicht verfügbar.',rate_limited:'Zu viele Anfragen. Bitte versuche es in einer Minute erneut.',result_pending:'Die Abfrage läuft noch. Es liegt noch kein bestätigtes Ergebnis vor.'}
const fail=(code:string,status:number)=>reply({ok:false,error:code,speech:messages[code]??'Die Anfrage konnte nicht abgeschlossen werden. Bitte prüfe die Verbindung in Omega Atelier.'},status)
async function digest(s:string) {return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('')}
const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')
async function body(req:Request) {
 if(!req.headers.get('content-type')?.startsWith('application/json'))throw Error('invalid')
 const text=await req.text()
 if(text.length>8192)throw Error('invalid')
 const parsed=JSON.parse(text)
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('invalid')
 return parsed
}
type Token={id:string;owner:string;scopes:string;expires:number}
export async function shortcutApi(req:Request,env:ShortcutsEnv) {
 const now=Date.now(),url=new URL(req.url),path=url.pathname.replace(/^\/api\/shortcuts\/?/,'')
 if(!env.SHORTCUTS_DB)return fail('not_configured',503)
 const q=(sql:string,...args:unknown[])=>env.SHORTCUTS_DB.prepare(sql).bind(...args)
 try {
  const auth=req.headers.get('authorization')??''
  if(path==='bridge/poll'||path==='bridge/result') {
   if(req.method!=='POST')return fail('method',405)
   if(!env.SHORTCUTS_BRIDGE_KEY||!env.SHORTCUTS_BRIDGE_OWNER)return fail('not_configured',503)
   if(await digest(auth)!==await digest('Bearer '+env.SHORTCUTS_BRIDGE_KEY))return fail('unauthorized',401)
   const input=await body(req)
   if(path==='bridge/result') {
    if(typeof input.id!=='string'||typeof input.ok!=='boolean')return fail('invalid_request',400)
    const result=JSON.stringify({ok:input.ok,...(input.ok?{data:input.data}:{error:typeof input.error==='string'?input.error.slice(0,200):'bridge_error'})})
    if(result.length>16000)return fail('result_too_large',400)
    const saved=await q("UPDATE shortcut_jobs SET state=?,result=? WHERE id=? AND owner=? AND state='running' AND expires>?",input.ok?'succeeded':'failed',result,input.id,env.SHORTCUTS_BRIDGE_OWNER,now).run()
    return reply({ok:saved.meta.changes===1})
   }
   const caps=Array.isArray(input.actions)?input.actions.filter(validAction):[]
   await q('INSERT INTO shortcut_bridge(id,updated,capabilities) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,capabilities=excluded.capabilities',now,JSON.stringify(caps)).run()
   await q('DELETE FROM shortcut_jobs WHERE created<?',now-86400000).run()
   await q("UPDATE shortcut_jobs SET state='expired' WHERE expires<=? AND state IN ('pending','running')",now).run()
   const job=await q(`UPDATE shortcut_jobs SET state='running',claimed=? WHERE id=(SELECT j.id FROM shortcut_jobs j JOIN shortcut_tokens t ON t.id=j.token_id WHERE j.owner=? AND j.state='pending' AND j.expires>? AND t.revoked IS NULL AND t.expires>? ORDER BY j.created LIMIT 1) AND state='pending' RETURNING id,action,payload,expires`,now,env.SHORTCUTS_BRIDGE_OWNER,now,now).first()
   return reply({ok:true,job:job?{...job,payload:JSON.parse(job.payload as string)}:null})
  }
  if(path==='tokens'||path.startsWith('tokens/')) {
   const origin=req.headers.get('origin')
   if(req.method!=='GET'&&(!origin||origin!==url.origin||!siteOrigins.has(origin)))return fail('origin',403)
   const owner=await confirmedOwner(auth,env.SUPABASE_URL,env.SUPABASE_ANON_KEY)
   if(!owner)return fail('unauthorized',401)
   if(path==='tokens'&&req.method==='GET') {
    const tokens=await q('SELECT id,label,scopes,created,expires,revoked FROM shortcut_tokens WHERE owner=? ORDER BY created DESC LIMIT 100',owner).all()
    const bridge=await q('SELECT updated,capabilities FROM shortcut_bridge WHERE id=1').first<{updated:number;capabilities:string}>()
    return reply({ok:true,tokens:tokens.results.map(t=>({...t,scopes:JSON.parse(t.scopes as string)})),bridge:{online:!!bridge&&bridge.updated>now-20000,actions:bridge?JSON.parse(bridge.capabilities):[]}})
   }
   if(path==='tokens'&&req.method==='POST') {
    const input=await body(req)
    if(typeof input.label!=='string'||!input.label.trim()||input.label.length>80||!Array.isArray(input.scopes)||!input.scopes.length||input.scopes.length>actions.length||!input.scopes.every(validAction))return fail('invalid_request',400)
    const count=await q('SELECT count(*) AS n FROM shortcut_tokens WHERE owner=? AND revoked IS NULL AND expires>?',owner,now).first<{n:number}>()
    if((count?.n??0)>=20)return fail('token_limit',409)
    const id=crypto.randomUUID(),token='oa_sc_'+secret(),expires=now+90*86400000
    await q('INSERT INTO shortcut_tokens(id,owner,label,digest,scopes,created,expires) VALUES(?,?,?,?,?,?,?)',id,owner,input.label.trim(),await digest(token),JSON.stringify([...new Set(input.scopes)]),now,expires).run()
    return reply({ok:true,id,token,expires},201)
   }
   if(path.startsWith('tokens/')&&req.method==='DELETE') {
    const id=path.slice(7)
    await q('UPDATE shortcut_tokens SET revoked=? WHERE id=? AND owner=?',now,id,owner).run()
    await q("UPDATE shortcut_jobs SET state='cancelled' WHERE token_id=? AND owner=? AND state='pending'",id,owner).run()
    return reply({ok:true})
   }
   return fail('method',405)
  }
  if(!auth.startsWith('Bearer oa_sc_'))return fail('unauthorized',401)
  const token=await q('SELECT id,owner,scopes,expires FROM shortcut_tokens WHERE digest=? AND revoked IS NULL AND expires>?',await digest(auth.slice(7)),now).first<Token>()
  if(!token)return fail('unauthorized',401)
  if(path==='v1/request-id'&&req.method==='GET')return reply({ok:true,id:crypto.randomUUID()})
  if(path.startsWith('v1/jobs/')&&req.method==='GET') {
   const job=await q('SELECT id,state,result,expires FROM shortcut_jobs WHERE id=? AND token_id=?',path.slice(8),token.id).first()
   if(!job)return fail('not_found',404)
   const state=(job.state==='pending'||job.state==='running')&&(job.expires as number)<=now?'expired':job.state
   return reply({ok:true,id:job.id,state,result:job.result?JSON.parse(job.result as string):null})
  }
  if((path==='v1/actions'||path==='v1/run')&&req.method==='POST') {
   const jobReply=async(id:string)=>{
    if(path!=='v1/run')return reply({ok:true,job:id},202)
    const until=Date.now()+18000
    while(Date.now()<until){
     const job=await q('SELECT state,result FROM shortcut_jobs WHERE id=? AND token_id=?',id,token.id).first()
     if(job?.result){const result=JSON.parse(job.result as string);return reply({...result,job:id,speech:result.ok?(result.data?.speech??'Die Aktion wurde ausgeführt.'):'Die Geräteaktion konnte nicht ausgeführt werden.'},result.ok?200:502)}
     if(job?.state==='cancelled'||job?.state==='expired')return fail(String(job.state),409)
     await new Promise(resolve=>setTimeout(resolve,800))
    }
    return reply({ok:false,error:'result_pending',job:id,speech:messages.result_pending},202)
   }

   const input=await body(req),idem=req.headers.get('idempotency-key')??''
   if(!validAction(input.action)||!validate(input.action,input.parameters??{})||!(/^[a-zA-Z0-9_-]{16,100}$/).test(idem))return fail('invalid_request',400)
   if(!JSON.parse(token.scopes).includes(input.action))return fail('forbidden',403)
   const payload=JSON.stringify(input.parameters??{})
   const existing=await q('SELECT id,action,payload FROM shortcut_jobs WHERE token_id=? AND idem=?',token.id,idem).first()
   if(existing)return existing.action===input.action&&existing.payload===payload?jobReply(existing.id as string):fail('idempotency_conflict',409)
   const bridge=await q('SELECT updated,capabilities FROM shortcut_bridge WHERE id=1').first<{updated:number;capabilities:string}>()
   if(token.owner!==env.SHORTCUTS_BRIDGE_OWNER||!bridge||bridge.updated<now-20000)return fail('bridge_offline',503)
   if(!JSON.parse(bridge.capabilities).includes(input.action))return fail('unsupported',422)
   const id=crypto.randomUUID()
   // One atomic statement enforces the rolling quota even for concurrent requests.
   const added=await q(`INSERT OR IGNORE INTO shortcut_jobs(id,token_id,owner,action,payload,idem,created,expires) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM shortcut_jobs WHERE token_id=? AND created>?)<20`,id,token.id,token.owner,input.action,payload,idem,now,now+60000,token.id,now-60000).run()
   if(!added.meta.changes) {
    const duplicate=await q('SELECT id,action,payload FROM shortcut_jobs WHERE token_id=? AND idem=?',token.id,idem).first()
    if(duplicate)return duplicate.action===input.action&&duplicate.payload===payload?jobReply(duplicate.id as string):fail('idempotency_conflict',409)
    return fail('rate_limited',429)
   }
   return jobReply(id)
  }
  return fail('not_found',404)
 }catch(e){return fail(e instanceof SyntaxError || e instanceof Error && e.message==='invalid'?'invalid_request':'request_failed',e instanceof SyntaxError || e instanceof Error && e.message==='invalid'?400:500)}
}
