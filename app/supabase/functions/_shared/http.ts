import {createClient} from 'npm:@supabase/supabase-js@2.108.2'
export const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'}
export function reply(data:unknown,status=200){return Response.json(data,{status,headers:cors})}
export function admin(){
  return createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}})
}
export async function identity(req:Request){
  const token=req.headers.get('authorization')?.replace(/^Bearer /i,'')
  if(!token)return null
  const {data,error}=await admin().auth.getUser(token)
  return error?null:data.user
}
