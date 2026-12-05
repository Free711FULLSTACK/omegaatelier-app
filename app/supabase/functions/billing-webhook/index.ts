import Stripe from 'npm:stripe@17.7.0'
import {stripeClient,plans} from '../_shared/billing.ts'
import {admin} from '../_shared/http.ts'
Deno.serve(async req=>{
  if(req.method!=='POST')return new Response(null,{status:405})
  const stripe=stripeClient(),secret=Deno.env.get('STRIPE_WEBHOOK_SECRET')
  if(!secret)return new Response(null,{status:503})
  let event:Stripe.Event
  try {event=await stripe.webhooks.constructEventAsync(await req.text(),req.headers.get('stripe-signature')??'',secret,undefined,Stripe.createSubtleCryptoProvider())}
  catch{return new Response(null,{status:400})}
  if(event.livemode)return new Response(null,{status:400})
  const isInvoice=event.type==='invoice.paid'
  if(!isInvoice&&!['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted'].includes(event.type))return new Response('ok')
  try{
    const invoice=isInvoice?event.data.object as Stripe.Invoice:null
    const sid=invoice?invoice.subscription:(event.data.object as Stripe.Subscription).id
    if(typeof sid!=='string')return new Response('ok')
    const sub=await stripe.subscriptions.retrieve(sid)
    const uid=sub.metadata.user_id
    if(!uid)return new Response('ok')
    const all=Object.entries(plans()),current=all.find(([,p])=>p.price===sub.items.data[0]?.price.id)
    if(!current)return new Response('ok')
    const db=admin()
    const {error}=await db.from('subscriptions').upsert({stripe_id:sid,user_id:uid,customer_id:typeof sub.customer==='string'?sub.customer:sub.customer.id,plan_id:current[0],status:sub.status,current_period_end:new Date(sub.current_period_end*1000).toISOString(),cancel_at_period_end:sub.cancel_at_period_end})
    if(error)throw error
    if(invoice&&['subscription_create','subscription_cycle'].includes(invoice.billing_reason??'')){
      const line=invoice.lines.data.find(l=>l.type==='subscription'&&!l.proration)
      const periodPlan=all.find(([,p])=>p.price===line?.price?.id)
      if(!periodPlan)throw Error('Preiskonfiguration fehlt')
      const {error}=await db.from('credit_ledger').upsert({user_id:uid,delta:periodPlan[1].credits,reason:'grant',ref_id:invoice.id},{onConflict:'user_id,reason,ref_id',ignoreDuplicates:true})
      if(error)throw error
    }
    return new Response('ok')
  }catch{return new Response(null,{status:500})}
})
