import { useEffect, useState } from 'react'
import { useAuthStore } from '@/store/useAuthStore'
import { supabase } from '@/lib/supabase'
import { BILLING_INTERVALS } from '@/lib/entitlements'

export type Offer = { plan_id: string; discount_percent: number; starts_at: string; ends_at: string }
type Snapshot = {
  userId: string
  offer: Offer | null
  credits: number | null
  reserved: number
  sub: boolean
  ready: boolean
}
const empty: Snapshot = { userId: '', offer: null, credits: null, reserved: 0, sub: false, ready: false }
const change = 'omega:credits-changed'
export const refreshCredits = () => window.dispatchEvent(new Event(change))

export function useAccountInfo() {
  const userId = useAuthStore(s => s.user?.id)
  const [snapshot, setSnapshot] = useState(empty)
  const [now, setNow] = useState(Date.now)
  const account = snapshot.userId === userId ? snapshot : empty
  useEffect(() => {
    setSnapshot(empty)
    if (!userId) return
    let generation = 0
    const refresh = async () => {
      const current = ++generation
      const time = new Date().toISOString()
      const [offers, balance, subscription] = await Promise.all([
        supabase.from('offers').select('plan_id,discount_percent,starts_at,ends_at')
          .eq('user_id', userId).lte('starts_at', time).gt('ends_at', time).order('ends_at').limit(1).maybeSingle(),
        supabase.from('credit_balance').select('available,reserved').eq('user_id', userId).maybeSingle(),
        supabase.from('subscriptions').select('status').eq('user_id', userId)
          .in('status', ['active','trialing']).limit(1).maybeSingle(),
      ])
      if (current !== generation) return
      setNow(Date.now())
      setSnapshot({
        userId, ready: !subscription.error, sub: !!subscription.data,
        offer: BILLING_INTERVALS.some(p => p.id === offers.data?.plan_id && p.priceCents !== null) ? offers.data : null,
        credits: balance.error ? null : Number(balance.data?.available ?? 0),
        reserved: balance.error ? 0 : Number(balance.data?.reserved ?? 0),
      })
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener(change, refresh)
    return () => {
      generation++
      window.removeEventListener('focus', refresh)
      window.removeEventListener(change, refresh)
    }
  }, [userId])
  const remaining = account.offer ? Math.max(0, Math.ceil((Date.parse(account.offer.ends_at) - now) / 1000)) : 0
  const activeOffer = remaining > 0
  useEffect(() => {
    if (!activeOffer) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [activeOffer])
  return { ...account, ready: !userId || account.ready, offer: remaining ? account.offer : null, remaining }
}
