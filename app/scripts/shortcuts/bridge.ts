// Build with esbuild and run with a private JSON config path as the first argument.
import {readFile} from 'node:fs/promises'
import {supported,executeRobot} from '../../server/shortcuts/robot'
import {validAction} from '../../server/shortcuts/actions'
const config=JSON.parse(await readFile(process.argv[2],'utf8'))
if(!['https://omegaatelier.de','https://omegaatelier.pages.dev'].includes(config.origin)||typeof config.key!=='string'||config.key.length<32)throw Error('Invalid local configuration')
const controller=new AbortController()
process.once('SIGTERM',()=>controller.abort())
process.once('SIGINT',()=>controller.abort())
const sleep=(ms:number)=>new Promise<void>(resolve=>{const done=()=>{clearTimeout(t);controller.signal.removeEventListener('abort',done);resolve()};const t=setTimeout(done,ms);controller.signal.addEventListener('abort',done,{once:true})})
async function cloud(path:string,input:unknown) {
 const res=await fetch(config.origin+'/api/shortcuts/bridge/'+path,{method:'POST',headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},body:JSON.stringify(input),redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])})
 if(!res.ok)throw Error('gateway_'+res.status)
 return res.json() as Promise<any>
}
async function robot<T=Record<string,any>>(path:string,body?:unknown):Promise<T> {
 if(!path.startsWith('/api/'))throw Error('route')
 const res=await fetch('http://127.0.0.1:8787'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])})
 if(!res.ok)throw Error('bridge_'+res.status)
 const data=await res.json() as any
 if(data.ok===false)throw Error('device_rejected')
 return data
}
let capabilities:string[]=[],lastCheck=0,previous=''
while(!controller.signal.aborted) {
 try {
  if(Date.now()-lastCheck>10000){capabilities=await supported(robot);lastCheck=Date.now()}
  const {job}=await cloud('poll',{actions:capabilities})
  if(job&&validAction(job.action)&&job.expires>Date.now()+2000) {
   let result
   try {result={id:job.id,ok:true,data:await executeRobot(job.action,job.payload,robot)}}
   catch(e){result={id:job.id,ok:false,error:e instanceof Error?e.message:'execution_failed'}}
   // Reporting may be retried. Device execution is never repeated after an uncertain result.
   for(let attempt=0;attempt<3;attempt++){try{await cloud('result',result);break}catch{await sleep(1000)}}
  }
  if(previous!=='online'){console.info('Omega shortcut bridge connected');previous='online'}
 } catch {
  if(previous!=='offline'){console.info('Omega shortcut bridge unavailable');previous='offline'}
 }
 await sleep(2500)
}
