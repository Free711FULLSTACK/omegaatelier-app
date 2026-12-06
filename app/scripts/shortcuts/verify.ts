import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {shortcutApi} from '../../server/shortcuts/api'
import {executeRobot} from '../../server/shortcuts/robot'
const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('server/shortcuts/schema.sql','utf8'))
const db = {
 prepare(text:string) {
  return {
   bind(...args:any[]) {
    return {
     first: async()=>sql.prepare(text).get(...args)??null,
     all: async()=>({results:sql.prepare(text).all(...args)}),
     run: async()=>({meta:{changes:Number(sql.prepare(text).run(...args).changes)}}),
    }
   }
  }
 }
}
const uid=crypto.randomUUID(),origin='https://omegaatelier.de',bridge='test-only-bridge-secret'
const env={SHORTCUTS_DB:db,SUPABASE_URL:'https://test.invalid',SUPABASE_ANON_KEY:'test',SHORTCUTS_BRIDGE_KEY:bridge,SHORTCUTS_BRIDGE_OWNER:uid}
const ownerEmail=process.env.OMEGA_TEST_OWNER_EMAIL
assert.ok(ownerEmail,'Set OMEGA_TEST_OWNER_EMAIL to the confirmed owner fixture before running this test')
let email=ownerEmail
globalThis.fetch=async()=>Response.json({id:uid,email,email_confirmed_at:'confirmed'})
const req=(path:string,method='GET',auth='Bearer login',data?:unknown,idem=crypto.randomUUID())=>shortcutApi(new Request(origin+'/api/shortcuts/'+path,{method,headers:{Authorization:auth,Origin:origin,'Content-Type':'application/json','Idempotency-Key':idem},body:data===undefined?undefined:JSON.stringify(data)}),env as any)
assert.equal((await req('v1/actions','POST','Bearer invalid',{})).status,401)
email='someone@example.invalid';assert.equal((await req('tokens')).status,401);email=ownerEmail
const created=await req('tokens','POST','Bearer login',{label:'Test',scopes:['robot.status','robot.start']});assert.equal(created.status,201)
const token=await created.json() as any;const auth='Bearer '+token.token
const nonce=await(await req('v1/request-id','GET',auth)).json() as any;assert.match(nonce.id,/^[a-f0-9-]{36}$/)
const list=await(await req('tokens')).json() as any;assert.ok(!JSON.stringify(list).includes(token.token))
assert.equal((await req('v1/actions','POST',auth,{action:'robot.status'})).status,503)
assert.equal((await req('bridge/poll','POST','Bearer wrong',{})).status,401)
await req('bridge/poll','POST','Bearer '+bridge,{actions:['robot.status','robot.start']})
assert.equal((await req('v1/actions','POST',auth,{action:'robot.home'})).status,403)
const idem=crypto.randomUUID(),input={action:'robot.status',parameters:{}}
const a=await(await req('v1/actions','POST',auth,input,idem)).json() as any
const b=await(await req('v1/actions','POST',auth,input,idem)).json() as any;assert.equal(a.job,b.job)
assert.equal((await req('v1/actions','POST',auth,{action:'robot.start'},idem)).status,409)
const claimed=await(await req('bridge/poll','POST','Bearer '+bridge,{actions:['robot.status']})).json() as any;assert.equal(claimed.job.id,a.job)
assert.equal((await(await req('bridge/poll','POST','Bearer '+bridge,{actions:['robot.status']})).json() as any).job,null)
await req('bridge/result','POST','Bearer '+bridge,{id:a.job,ok:true,data:{speech:'Teststatus'}})
const result=await(await req('v1/jobs/'+a.job,'GET',auth)).json() as any;assert.equal(result.state,'succeeded');assert.equal(result.result.data.speech,'Teststatus')
const spoken=await(await req('v1/run','POST',auth,input,idem)).json() as any;assert.equal(spoken.speech,'Teststatus')
for(let i=0;i<19;i++)assert.equal((await req('v1/actions','POST',auth,input)).status,202)
assert.equal((await req('v1/actions','POST',auth,input)).status,429)
await req('tokens/'+token.id,'DELETE');assert.equal((await req('v1/jobs/'+a.job,'GET',auth)).status,401)
const writes:any[]=[]
const robot:any=async(path:string,body:any)=>{if(body){writes.push(body);return {ok:true}};if(path==='/api/health')return {profile:'cloud'};if(path==='/api/capabilities')return {features:['rooms','fan','start'],fan_levels:['normal']};if(path==='/api/state')return {online:true,state:'docked',battery:95};if(path.startsWith('/api/map/vector'))return {ok:true,layout_revision:'new',rooms:[{id:7,name:'Room'}],width:100,height:100};throw Error('unexpected')}
const status=await executeRobot('robot.status',{},robot);assert.match(status.speech,/95 Prozent/)
await assert.rejects(()=>executeRobot('robot.clean-rooms',{rooms:[7],revision:'old',confirmedFloor:true},robot),/map_changed/)
await assert.rejects(()=>executeRobot('robot.clean-rooms',{rooms:[7,7],revision:'new',confirmedFloor:true},robot),/invalid_parameters/)
await assert.rejects(()=>executeRobot('robot.clean-zone',{rect:[0,0,1.5,2],revision:'new',confirmedFloor:true},robot),/invalid_parameters/)
await assert.rejects(()=>executeRobot('robot.fan',{level:'turbo'},robot),/level_unsupported/)
assert.equal(writes.length,0)
await executeRobot('robot.clean-rooms',{rooms:[7],revision:'new',confirmedFloor:true},robot);assert.equal(writes.length,1)
console.log('PASS auth, scope, revocation, offline, idempotency, job claim, results, rate limit, stale rooms and level validation')
