/**
 * Privater Tresor im eigenen Konto (Claude, Runde 15): Wohnung, Roboterkarte und
 * Raumzuordnungen der Geräte liegen als eine Zeile in `projects` — Row Level Security
 * lässt ausschließlich den Eigentümer lesen und schreiben. So sind die Daten auch
 * auf dem Handy da, wenn der Mac nicht erreichbar ist.
 */
import { supabase, supabaseReady } from '@/lib/supabase'
import type { Floor } from '@/types'
import type { HrVectorMap } from '@/features/robomap/homerun'

export const VAULT_NAME = 'omega:private-home'
export interface Vault {
  kind?: 'omega-private-home'
  v?: number
  floor?: Floor
  map?: HrVectorMap
  /** Geräte-Id → Raum-Id des Grundrisses */
  deviceRooms?: Record<string, string>
  savedAt?: string
  source?: string
}

export async function readVault(owner: string): Promise<{ id: string; data: Vault; updated: string } | null> {
  if (!supabaseReady) return null
  const { data, error } = await supabase.from('projects').select('id, data, updated_at')
    .eq('user_id', owner).eq('name', VAULT_NAME).order('updated_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw error
  return data ? { id: data.id as string, data: (data.data ?? {}) as Vault, updated: data.updated_at as string } : null
}

let queue: Promise<unknown> = Promise.resolve()
/** Teilweise Aktualisierung; Schreibvorgänge laufen nacheinander, damit nichts überschrieben wird. */
export function writeVault(owner: string, patch: Partial<Vault>): Promise<void> {
  const run = async () => {
    const { data: s } = await supabase.auth.getSession()
    if (!s.session || s.session.user.id !== owner) throw Error('Bitte melde dich erneut an.')
    const current = await readVault(owner)
    const now = new Date().toISOString()
    const next: Vault = { ...(current?.data ?? {}), ...patch, kind: 'omega-private-home', v: 1, savedAt: now }
    if (current) {
      const { error } = await supabase.from('projects').update({ data: next, updated_at: now }).eq('id', current.id).eq('user_id', owner)
      if (error) throw error
    } else {
      const { error } = await supabase.from('projects').insert({ user_id: owner, name: VAULT_NAME, description: 'Privater Wohnungszwilling (nur dieses Konto)', data: next })
      if (error) throw error
    }
  }
  const p = queue.then(run, run)
  queue = p.catch(() => {})
  return p
}

/** Grobe Gleichheit ohne Zeitstempel, damit unveränderte Daten nicht neu geschrieben werden. */
export function sameData(a: unknown, b: unknown) {
  const strip = (v: unknown) => JSON.stringify(v, (k, x) => (k === 'fetched_at' || k === 'savedAt' ? undefined : x))
  return strip(a) === strip(b)
}
