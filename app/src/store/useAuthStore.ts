/**
 * Auth store — wraps Supabase auth state for the app.
 * Keeps the current session/user in sync with any auth changes.
 */

import { matchesOwner } from '@/lib/auth/owner'
import { create } from 'zustand'
import type { Session, User } from '@supabase/supabase-js'
import { supabase, supabaseReady } from '@/lib/supabase'

interface AuthState {
  ownerId: string | null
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
  signInWithOAuth: (provider: 'google', privateTwin?: boolean) => Promise<{ error?: string }>
  signOut: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, _get) => ({
  ownerId: null,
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
    let version = 0
    const update = (session:Session|null) => {
      const current = ++version
      const user = session?.user ?? null
      set({session, user, ownerId:user && user.id===_get().ownerId && user.email===_get().user?.email && user.email_confirmed_at ? user.id:null, initialized:true})
      if (user) void matchesOwner(user).then(matches=>{
        if (version === current && matches) set({ownerId:user.id})
      }).catch(()=>{})
    }
    supabase.auth.onAuthStateChange((event, session) => {
      update(session)
      if (event === 'PASSWORD_RECOVERY') {
        const path = import.meta.env.BASE_URL+'login/passwort'
        if (location.pathname !== path) {
          window.history.replaceState(null,'',path)
          window.dispatchEvent(new PopStateEvent('popstate'))
        }
      }
    })
    const { data } = await supabase.auth.getSession()
    if (!version) update(data.session)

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
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error?.code === 'invalid_credentials') return { error: 'E-Mail oder Passwort stimmt nicht. Prüfe die verwendete Adresse oder setze dein Passwort zurück.' }
      if (error?.code === 'email_not_confirmed') return { error: 'Bestätige die E-Mail-Adresse über den Link in deinem Postfach.' }
      return error ? { error: error.message } : {}
    } catch { return { error: 'Der Anmeldedienst ist gerade nicht erreichbar.' } }
    finally { set({ loading: false }) }
  },

  signUpWithPassword: async (email, password, name) => {
    if (!supabaseReady) return { error: 'Die Cloud-Anmeldung ist hier nicht eingerichtet.' }
    set({ loading: true })
    try {
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { name }, emailRedirectTo: new URL(import.meta.env.BASE_URL + 'login', window.location.origin).href },
      })
      if (!error) return {}
      // Supabase meldet englisch; die Regeln des Projekts verständlich auf Deutsch (Claude, Runde 15)
      if (error.code === 'weak_password' || /password should/i.test(error.message))
        return { error: 'Das Passwort braucht mindestens 8 Zeichen mit einem Kleinbuchstaben, einem Großbuchstaben und einer Ziffer.' }
      if (error.code === 'user_already_exists' || /already registered/i.test(error.message)) return { error: 'Für diese E-Mail gibt es schon ein Konto. Melde dich an oder setze das Passwort zurück.' }
      if (error.code === 'over_email_send_rate_limit') return { error: 'Gerade wurden zu viele Mails verschickt. Bitte in ein paar Minuten erneut versuchen.' }
      return { error: error.message }
    } catch { return { error: 'Der Anmeldedienst ist gerade nicht erreichbar.' } }
    finally { set({ loading: false }) }
  },

  signInWithOAuth: async (provider, privateTwin = false) => {
    if (!supabaseReady) return { error: "Cloud-Anmeldung ist nicht eingerichtet." }
    const target = new URL(import.meta.env.BASE_URL + 'login', window.location.origin)
    if (privateTwin) target.searchParams.set('weiter', 'mein-zwilling')
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: target.href,
        ...(provider === 'google' && { queryParams: { prompt: 'select_account' } }),
      },
    })
    return error ? { error: error.message } : {}
  },

  signOut: async () => {
    if (!supabaseReady) {
      const response = await fetch('/__local/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      if (response.ok) set({ localAdmin: false })
      return
    }
    await supabase.auth.signOut()
    set({ user: null, session: null, ownerId:null })
  },
}))

// auto-initialize (once)
let didInit = false
export function ensureAuthInit() {
  if (didInit) return
  didInit = true
  void useAuthStore.getState().init()
}
