import Stripe from 'npm:stripe@17.7.0'
import {admin,cors,identity,reply} from './http.ts'
export function stripeClient(){
  const key=Deno.env.get('STRIPE_SECRET_KEY')
  if(!key?.startsWith('sk_test_'))throw Error('Stripe-Testzugang fehlt.')
  return new Stripe(key,{httpClient:Stripe.createFetchHttpClient()})
}
export function plans(){
  const rows=JSON.parse(Deno.env.get('ATELIER_BILLING_PLANS')||'{}') as Record<string,{price:string;credits:number}>
  return Object.fromEntries(Object.entries(rows).filter(([id,p])=>['woche','monat','jahr'].includes(id)&&/^price_/.test(p.price)&&Number.isSafeInteger(p.credits)&&p.credits>=0))
}
export async function billing(req:Request,kind:'checkout'|'portal'){
  if(req.method==='OPTIONS')return new Response(null,{headers:cors})
  if(req.method!=='POST')return reply({},405)
  const user=await identity(req)
  if(!user)return reply({error:'Bitte melde dich an.'},401)
  try{
    const stripe=stripeClient(),origin=new URL(Deno.env.get('ATELIER_APP_ORIGIN')!).origin
    const db=admin()
    const {data:sub,error}=await db.from('subscriptions').select('customer_id,status').eq('user_id',user.id).order('current_period_end',{ascending:false}).limit(1).maybeSingle()
    if(error)throw error
    if(kind==='portal'||sub&&['active','trialing'].includes(sub.status)){
      if(!sub)return reply({error:'Kein verwaltbares Abo.'},409)
      const session=await stripe.billingPortal.sessions.create({customer:sub.customer_id,return_url:origin+'/app/profil'})
      return reply({url:session.url})
    }
    const input=await req.json(),plan=plans()[input.plan]
    if(!plan)return reply({error:'Paket ist noch nicht verfügbar.'},400)
    const {data:offer}=await db.from('offers').select('promotion_id').eq('user_id',user.id).eq('plan_id',input.plan).lte('starts_at',new Date().toISOString()).gt('ends_at',new Date().toISOString()).limit(1).maybeSingle()
    const session=await stripe.checkout.sessions.create({mode:'subscription',line_items:[{price:plan.price,quantity:1}],
      ...(sub?{customer:sub.customer_id}:{customer_email:user.email}),client_reference_id:user.id,
      subscription_data:{metadata:{user_id:user.id,plan_id:input.plan}},
      ...(offer?{discounts:[{promotion_code:offer.promotion_id}]}:{}),
      success_url:origin+'/app/profil',cancel_url:origin+'/app'})
    return reply({url:session.url})
  }catch{return reply({error:'Die Abo-Verwaltung ist derzeit nicht verfügbar.'},503)}
}
