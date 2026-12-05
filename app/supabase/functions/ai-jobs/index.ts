import {admin,cors,identity,reply} from '../_shared/http.ts'
import {gemini,detectWalls} from './provider.ts'
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors})
  if(req.method!=='POST')return reply({},405)
  const user=await identity(req)
  if(!user)return reply({error:'Bitte melde dich an.'},401)
  if(!Deno.env.get('GEMINI_API_KEY')||!Deno.env.get('GEMINI_IMAGE_MODEL'))return reply({error:'Bilddienst ist noch nicht eingerichtet.'},503)
  const raw=await req.text()
  if(raw.length>9000000)return reply({error:'Bild zu groß.'},413)
  let input
  try{input=JSON.parse(raw)}catch{return reply({error:'Ungültige Eingabe.'},400)}
  const {id,kind,params}=input
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)||!['redesign','floor-render','detect-walls'].includes(kind)||!params||JSON.stringify(params).length>3000||!['standard','hd'].includes(params.quality))return reply({error:'Ungültige Gestaltung.'},400)
  if(kind==='detect-walls'&&(!Deno.env.get('GEMINI_VISION_MODEL')||typeof params.designId!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(params.designId)))return reply({error:'Wanderkennung nicht verfügbar.'},400)
  const image=typeof input.image==='string' && input.image.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/)?.[1]
  const mask=typeof input.mask==='string' && input.mask.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/)?.[1]
  if(!image||(input.mask&&!mask))return reply({error:'Das Bild ist ungültig.'},400)
  const db=admin(),folder=user.id+'/'+id
  await db.rpc('expire_atelier_jobs')
  const {data:reserved,error}=await db.rpc('reserve_atelier_job',{uid:user.id,job:id,task:kind,options:params,masked:!!mask})
  if(error)return reply({error:error.message.includes('Guthaben')?'Deine Credits reichen für diesen Auftrag nicht aus.':'Auftrag konnte nicht angelegt werden.'},409)
  if(!reserved){const {data}=await db.from('ai_jobs').select('id,status').eq('id',id).eq('user_id',user.id).single();return reply(data)}
  async function run(){
    try{
      const put=async(bucket:string,path:string,encoded:string,mime:string)=>{
        const {error}=await db.storage.from(bucket).upload(path,bytes(encoded),{contentType:mime})
        if(error)throw error
      }
      await put('uploads',folder+'/input.jpg',image,'image/jpeg')
      if(kind==='detect-walls'){
        const segments=await detectWalls(image)
        const {error}=await db.rpc('finish_atelier_walls',{job:id,segments})
        if(error)throw error
        return
      }
      if(mask)await put('uploads',folder+'/mask.png',mask,'image/png')
      const prompt=(kind==='floor-render'?'Render this floor plan as a realistic overhead architectural illustration. Preserve the plan geometry.':'Redesign this room photograph. Preserve the room geometry and camera angle.')+' Design preferences: '+JSON.stringify(params)
      const out=await gemini.generate({image,mask:mask||undefined,prompt,quality:params.quality})
      const path=folder+'/result.'+({'image/png':'png','image/webp':'webp','image/jpeg':'jpg'}[out.mime]??'png')
      await put('renders',path,out.data,out.mime)
      const {error}=await db.rpc('finish_atelier_job',{job:id,result_path:path,failure:null});if(error)throw error
    }catch{await db.rpc('finish_atelier_job',{job:id,result_path:null,failure:'Bildverarbeitung fehlgeschlagen. Die reservierten Credits sind wieder verfügbar.'})}
  }
  EdgeRuntime.waitUntil(run())
  return reply({id,status:'running'},202)
})
