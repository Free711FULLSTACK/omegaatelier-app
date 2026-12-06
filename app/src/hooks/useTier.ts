import { useMemo } from 'react'
import { useAuthStore } from '@/store/useAuthStore'
import {
  resolveTier, hasFeature, tierLabel,
  type FeatureKey, type Tier,
} from '@/lib/entitlements'

export function useTier(): {
  tier: Tier
  label: string
  admin: boolean
  can: (f: FeatureKey) => boolean
} {
  const adminRole = useAuthStore(({ localAdmin, user, ownerId }) => localAdmin || (
    !!user?.email_confirmed_at &&
    (user.app_metadata?.role === 'admin' || ownerId === user.id)
  ))
  return useMemo(() => {
    if (adminRole) return { tier: 'max' as const, label: 'ADMIN', admin: true, can: (f: FeatureKey) => hasFeature('max', f) }
    const tier = resolveTier()
    return { tier, label: tierLabel(tier), admin: false, can: (f: FeatureKey) => hasFeature(tier, f) }
  }, [adminRole])
}
