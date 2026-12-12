import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Sparkles } from 'lucide-react'
import { useAuthStore } from '@/store/useAuthStore'
import { supabase, supabaseReady } from '@/lib/supabase'
import { BILLING_INTERVALS, CREDIT_COSTS } from '@/lib/entitlements'
import { AtelierDialog } from './Dialog'
import type { Offer } from './account'
import './membership.css'

const currency = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const costs = [
  ['Raum neu gestalten', CREDIT_COSTS.redesign],
  ['Grundriss rendern', CREDIT_COSTS.floorRender],
  ['Wände erkennen', CREDIT_COSTS.detectWalls],
  ['HD-Qualität', '+' + CREDIT_COSTS.hd],
] as const

function useBillingLink() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<symbol>()
  useEffect(() => () => { request.current = undefined }, [])
  async function visit(plan?: string) {
    if (request.current) return
    const id = Symbol()
    request.current = id
    setBusy(true)
    setError('')
    try {
      const { data, error } = await supabase.functions.invoke(plan ? 'billing-checkout' : 'billing-portal', {
        body: plan ? { plan } : {},
      })
      if (request.current !== id) return
      if (error || typeof data?.url !== 'string') throw Error()
      const target = new URL(data.url)
      if (target.username || target.password || (target.origin !== 'https://billing.stripe.com' &&
          !(plan && target.origin === 'https://checkout.stripe.com'))) throw Error()
      location.assign(target.href)
    } catch {
      if (request.current === id) setError('Die Abo-Verwaltung ist derzeit nicht erreichbar. Bitte versuche es später erneut.')
    } finally {
      if (request.current === id) { setBusy(false); request.current = undefined }
    }
  }
  return { busy, error, visit }
}

export function ManageSubscription() {
  const { busy, error, visit } = useBillingLink()
  return <>
    <button className="at-pill alt" disabled={busy} onClick={() => void visit()}>Abo verwalten oder kündigen</button>
    {error && <p role="alert">{error}</p>}
  </>
}

type IntervalId = typeof BILLING_INTERVALS[number]['id']

export function Billing({ close, offer, subscribed }: { close: () => void; offer: Offer | null; subscribed: boolean }) {
  const user = useAuthStore(s => s.user)
  const [selected, setSelected] = useState<IntervalId>(() => BILLING_INTERVALS.find(p => p.id === offer?.plan_id)?.id ?? 'monat')
  const active = BILLING_INTERVALS.find(p => p.id === selected)!
  const { busy, error, visit } = useBillingLink()
  const enabled = import.meta.env.VITE_ATELIER_CHECKOUT === 'true' && supabaseReady && !!user &&
    active.priceCents !== null && active.credits !== null
  return (
    <AtelierDialog wide title="Omega Atelier Pro" close={close} variant="membership">
      <div className="member-art">
        <p>Omega Atelier <b>Pro</b></p>
        <h3>Mehr Raum für<br /><em>deine Ideen.</em></h3>
        <span>Automatisch einrichten, Etagen zusammen ansehen und den Sonnenverlauf prüfen.</span>
      </div>
      <div className="member-content">
        <div className="member-title"><h3>Deine Laufzeit</h3><span>Pro</span></div>
        <div role="group" aria-label="Laufzeit wählen" className="member-options">
          {BILLING_INTERVALS.map(p => {
            const discount = offer?.plan_id === p.id ? offer.discount_percent : 0
            return <button key={p.id} type="button" disabled={busy} aria-pressed={p.id === selected} onClick={() => setSelected(p.id)}>
              <i>{p.id === selected && <Check size={12} strokeWidth={3} />}</i>
              <span><strong>{p.label}</strong>{p.credits !== null && <small>{p.credits} Credits je {p.period}</small>}</span>
              <span>{p.priceCents === null ? 'Auf Anfrage' : <>
                {discount > 0 && <del>{currency.format(p.priceCents / 100)}</del>}
                {currency.format(p.priceCents / 100 * (1 - discount / 100))}
              </>}</span>
            </button>
          })}
        </div>
        <div className="member-costs">
          <h4><Sparkles size={16}/> Credits für KI-Aufträge</h4>
          <dl>{costs.map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{amount}</dd></div>)}</dl>
          <p>Credits werden beim Start reserviert und erst bei Erfolg abgebucht.</p>
        </div>
        {subscribed ? <ManageSubscription /> : <>
          {enabled ? <button className="member-cta" disabled={busy} onClick={() => void visit(active.id)}>
            {busy ? 'Wird geöffnet …' : 'Zum Test-Checkout'} <ArrowRight size={17} />
          </button> : <Link className="member-cta" to={'/kontakt?paket=pro&laufzeit=' + active.id}>
            {active.period === 'Woche' ? 'Wochenabo' : active.period === 'Jahr' ? 'Jahresabo' : 'Monatsabo'} anfragen <ArrowRight size={17}/>
          </Link>}
          <p className="member-note">{enabled ? 'Stripe-Testmodus · Details im Checkout' :
            active.credits === null ? 'Unverbindliche Anfrage inkl. Credit-Kontingent' : 'Unverbindlich und ohne Zahlung'}</p>
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="member-skip" type="button" onClick={close}>{subscribed ? 'Zurück zum Atelier' : 'Kostenlos weiterplanen'}</button>
        <div className="member-links"><Link to="/preise">Alle Pakete</Link><Link to="/agb">AGB</Link><Link to="/datenschutz">Datenschutz</Link></div>
      </div>
    </AtelierDialog>
  )
}
