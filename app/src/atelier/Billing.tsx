import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,Crown} from 'lucide-react'
import {useAuthStore} from '@/store/useAuthStore'
import {supabase} from '@/lib/supabase'
import {BILLING_INTERVALS} from '@/lib/entitlements'
import {AtelierDialog} from './Dialog'
type Offer={plan_id:string;discount_percent:number;starts_at:string;ends_at:string}
export function useAccountInfo(){
  const user=useAuthStore(s=>s.user)
  const [offer,setOffer]=useState<Offer|null>(null),[credits,setCredits]=useState<number|null>(null),[sub,setSub]=useState(false),[now,setNow]=useState(Date.now)
  useEffect(()=>{
    let live=true;setOffer(null);setCredits(null);setSub(false)
    if(!user)return
    const refresh=async()=>{
      const [o,b,s]=await Promise.all([
        supabase.from('offers').select('plan_id,discount_percent,starts_at,ends_at').eq('user_id',user.id).lte('starts_at',new Date().toISOString()).gt('ends_at',new Date().toISOString()).order('ends_at').limit(1).maybeSingle(),
        supabase.from('credit_balance').select('balance').eq('user_id',user.id).maybeSingle(),
        supabase.from('subscriptions').select('status').eq('user_id',user.id).in('status',['active','trialing']).limit(1).maybeSingle()
      ])
      if(live){setOffer(BILLING_INTERVALS.some(p=>p.id===o.data?.plan_id&&p.priceCents!==null)?o.data:null);if(!b.error)setCredits(Number(b.data?.balance??0));setSub(!!s.data)}
    };void refresh();window.addEventListener('focus',refresh)
    return()=>{live=false;window.removeEventListener('focus',refresh)}
  },[user])
  useEffect(()=>{if(!offer)return;const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t)},[offer])
  const remaining=offer?Math.max(0,Math.ceil((Date.parse(offer.ends_at)-now)/1000)):0
  return {offer:remaining?offer:null,remaining,credits,sub}
}
export function Billing({close,offer}:{close:()=>void;offer:Offer|null}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  const user=useAuthStore(s=>s.user)
  const options=BILLING_INTERVALS.filter(p=>p.priceCents!==null)
  const [selected,setSelected]=useState(offer?.plan_id??'monat')
  const active=options.find(p=>p.id===selected)??options[0]
  const enabled=import.meta.env.VITE_ATELIER_CHECKOUT==='true'&&!!user&&active.credits!==null
  async function checkout(){
    setBusy(true);setError('')
    const {data,error}=await supabase.functions.invoke('billing-checkout',{body:{plan:active.id}})
    if(error||!data?.url){setBusy(false);setError('Der Checkout ist derzeit nicht verfügbar.');return}
    const target=new URL(data.url);if(target.protocol==='https:'&&['checkout.stripe.com','billing.stripe.com'].includes(target.hostname))location.assign(target.href)
    else {setBusy(false);setError('Ungültiger Checkout-Link.')}
  }
  return <AtelierDialog wide title="Gestalte ohne Grenzen" close={close}><div className="at-billing"><img src="/atelier/section.webp" alt="Architekturschnitt durch das Omega-Haus"/><div><Crown/><h3>Omega Atelier Pro</h3><p>Räume automatisch einrichten, Etagen zusammen betrachten und den Sonnenverlauf im Modell prüfen.</p>
    {options.map(p=><button type="button" aria-pressed={p.id===active.id} onClick={()=>setSelected(p.id)} className="at-price" key={p.id}><strong>{p.label}</strong><span>{offer?.plan_id===p.id?<><del>{Number(p.priceCents)/100} €</del> {((Number(p.priceCents)/100)*(1-offer.discount_percent/100)).toLocaleString('de',{style:'currency',currency:'EUR'})}</>:Number(p.priceCents)/100+' €'} / {p.period}{p.credits!==null&&<small>✦ {p.credits} Credits je {p.period}</small>}</span></button>)}
    <p className="at-sub">{enabled?'Testmodus · Vertragsdetails im Checkout.':'Du kannst Pro unverbindlich anfragen.'}</p>{enabled?<button className="at-pill" disabled={busy} onClick={checkout}>Zum Test-Checkout</button>:<Link className="at-pill" to="/kontakt?paket=pro">Paket anfragen <ArrowRight size={16}/></Link>}
    {error&&<p role="alert">{error}</p>}<div className="at-legal"><Link to="/agb">AGB</Link><Link to="/datenschutz">Datenschutz</Link><Link to="/preise">Alle Pakete</Link></div></div></div></AtelierDialog>
}
export function ManageSubscription(){
  const [error,setError]=useState('')
  return <><button className="at-pill alt" onClick={async()=>{const {data,error}=await supabase.functions.invoke('billing-portal',{body:{}});if(error||!data?.url){setError('Abo-Verwaltung nicht erreichbar.');return}const target=new URL(data.url);if(target.origin==='https://billing.stripe.com')location.assign(target.href)}}>Abo verwalten · Verträge hier kündigen</button>{error&&<p role="alert">{error}</p>}</>
}
