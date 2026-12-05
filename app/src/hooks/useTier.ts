import { useMemo } from 'react'
import { useAuthStore } from '@/store/useAuthStore'
import {
  resolveTier, hasFeature, isAdmin, tierLabel,
  type FeatureKey, type Tier,
} from '@/lib/entitlements'

/**
 * useTier — the active plan, its display label, admin flag and a feature gate,
 * in one hook. Developers (DEV_EMAILS) always resolve to `max`; everyone else
 * gets the plan chosen on the landing page (default free). `admin` is surfaced
 * so the UI can show the always-visible plan/Admin badges.
 */
export function useTier(): {
  tier: Tier
  label: string
  admin: boolean
  can: (f: FeatureKey) => boolean
} {
  const email = useAuthStore((s) => s.user?.email ?? null)
  const adminRole = useAuthStore(s => s.localAdmin || (s.user?.app_metadata?.role === 'admin' && !!s.user.email_confirmed_at))
  return useMemo(() => {
    if (adminRole) return { tier: 'max' as const, label: 'ADMIN', admin: true, can: (f: FeatureKey) => hasFeature('max', f) }
    const tier = resolveTier(email)
    return { tier, label: tierLabel(tier), admin: isAdmin(email), can: (f: FeatureKey) => hasFeature(tier, f) }
  }, [email, adminRole])
}
