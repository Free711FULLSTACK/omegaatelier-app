/**
 * Auth store — wraps Supabase auth state for the app.
 * Keeps the current session/user in sync with any auth changes.
 */

import { create } from 'zustand'
import type { Session, User } from '@supabase/supabase-js'
import { supabase, supabaseReady } from '@/lib/supabase'

interface AuthState {
  localEnabled: boolean
  localAdmin: boolean
  user: User | null
  session: Session | null
  loading: boolean
  ready: boolean
  initialized: boolean

  init: () => Promise<void>
  signInWithPassword: (email: string, password: string) => Promise<{ error?: string }>
  signUpWithPassword: (email: string, password: string, name?: string) => Promise<{ error?: string }>
  signInWithOAuth: (provider: 'google' | 'apple') => Promise<void>
  signOut: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, _get) => ({
  localEnabled: false,
  localAdmin: false,
  user: null,
  session: null,
  loading: false,
  ready: supabaseReady,
  initialized: false,

  init: async () => {
    if (!supabaseReady) {
      if (['localhost', '127.0.0.1'].includes(location.hostname)) {
        const refresh = async () => {
          try {
            const response = await fetch('/__local/session', { cache: 'no-store' })
            if (!response.ok) throw new Error()
            const data = await response.json()
            set({ localEnabled: data.enabled === true, localAdmin: data.role === 'ADMIN', initialized: true })
          } catch { set({ localEnabled: false, localAdmin: false, initialized: true }) }
        }
        await refresh()
        window.addEventListener('focus', refresh)
        window.setInterval(refresh, 60_000)
      } else set({ initialized: true })
      return
    }
    const { data } = await supabase.auth.getSession()
    set({
      session: data.session ?? null,
      user: data.session?.user ?? null,
      initialized: true,
    })
    supabase.auth.onAuthStateChange((_event, session) => {
      set({ session, user: session?.user ?? null })
    })
  },

  signInWithPassword: async (email, password) => {
    if (!supabaseReady) {
      if (!_get().localEnabled) return { error: 'Anmeldung auf diesem Gerät nicht eingerichtet.' }
      set({ loading: true })
      try {
        const response = await fetch('/__local/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }), cache: 'no-store' })
        if (!response.ok) return { error: response.status === 429 ? 'Bitte in einer Minute erneut versuchen.' : 'Anmeldung fehlgeschlagen.' }
        const data = await response.json()
        if (data.role !== 'ADMIN') return { error: 'Konto konnte nicht bestätigt werden.' }
        set({ localAdmin: true })
        return {}
      } catch { return { error: 'Lokaler Kontodienst ist nicht erreichbar.' } }
      finally { set({ loading: false }) }
    }
    set({ loading: true })
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    set({ loading: false })
    return error ? { error: error.message } : {}
  },

  signUpWithPassword: async (email, password, name) => {
    if (!supabaseReady) return { error: 'Supabase nicht konfiguriert' }
    set({ loading: true })
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name } },
    })
    set({ loading: false })
    return error ? { error: error.message } : {}
  },

  signInWithOAuth: async (provider) => {
    if (!supabaseReady) return
    // Respect the deploy base path (BASE_URL ends with '/'), so the OAuth
    // round-trip returns to e.g. https://host/OmegaAtelier/plans — not /plans,
    // which 404s on GitHub Pages. This exact URL must be allow-listed in
    // Supabase → Authentication → URL Configuration (see docs/AUTH_SETUP.md).
    await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}plans` },
    })
  },

  signOut: async () => {
    if (!supabaseReady) {
      const response = await fetch('/__local/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      if (response.ok) set({ localAdmin: false })
      return
    }
    await supabase.auth.signOut()
    set({ user: null, session: null })
  },
}))

// auto-initialize (once)
let didInit = false
export function ensureAuthInit() {
  if (didInit) return
  didInit = true
  void useAuthStore.getState().init()
}
