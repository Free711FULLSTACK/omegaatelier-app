import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAuthStore } from '@/store/useAuthStore'
import { supabaseReady } from '@/lib/supabase'
import { AlertCircle, MailCheck } from 'lucide-react'
import { MarketingLayout } from '@/components/marketing/Marketing'

export function LoginPage() {
  const [query] = useSearchParams()
  const privateTwin = query.get('weiter') === 'mein-zwilling'
  const user = useAuthStore((s) => s.user)
  const localEnabled = useAuthStore(s => s.localEnabled)
  const localAdmin = useAuthStore(s => s.localAdmin)
  const loading = useAuthStore((s) => s.loading)
  const signIn = useAuthStore((s) => s.signInWithPassword)
  const signUp = useAuthStore((s) => s.signUpWithPassword)
  const initialized = useAuthStore(s => s.initialized)
  const available = supabaseReady || localEnabled
  const oauth = useAuthStore((s) => s.signInWithOAuth)

  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)

  if (localAdmin || user) return <Navigate to={privateTwin ? "/app/mein-zwilling" : "/app/profil"} replace />

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    const r = mode === 'signin'
      ? await signIn(email, password)
      : await signUp(email, password, name)
    if (r.error) setErr(r.error)
    else if (mode === 'signup') setSentTo(email)
  }

  return (
    <MarketingLayout title="Anmelden">
    <div className="oa-auth-shell oa-wrap">
      <div className="oa-auth-content">
        <div className="mb-6 text-center">
          <h1>Willkommen im Atelier.</h1>
          <div className="text-sm text-[color:var(--muted)] mt-1">
            {localEnabled ? 'Dein lokales Atelier-Konto.' : privateTwin ? 'Melde dich mit deinem persönlichen Atelier-Konto an.' : 'Dein Zugang zum Atelier.'}
          </div>
        </div>

        {initialized && !available && (
          <div className="mb-4 surface p-3 flex gap-2 items-start text-xs" style={{ borderColor: 'rgba(208,100,100,0.4)' }}>
            <AlertCircle size={14} className="text-[color:var(--color-omega-danger)] mt-0.5" />
            <div>
              Die Cloud-Anmeldung ist derzeit nicht verfügbar. Du kannst dein Projekt ohne Konto lokal in diesem Browser starten.
            </div>
          </div>
        )}

        <div className="surface p-6 shadow-[var(--shadow-soft)]">
          {sentTo ? (
            <div className="text-center py-4">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full" style={{ background: 'color-mix(in srgb, var(--accent) 16%, transparent)', color: 'var(--accent)' }}>
                <MailCheck size={26} />
              </div>
              <h2 className="font-display text-xl mb-1">Fast geschafft</h2>
              <p className="text-sm text-[color:var(--muted)] leading-relaxed">
                Wir haben dir eine Bestätigungsmail an<br />
                <span className="text-[color:var(--text)] font-medium">{sentTo}</span> gesendet.
                Öffne den Link darin, um dein Konto zu aktivieren.
              </p>
              <p className="mt-3 text-xs text-[color:var(--muted)]">
                Keine Mail erhalten? Prüfe den Spam-Ordner oder{' '}
                <button onClick={() => { setSentTo(null); setMode('signin') }} className="text-[color:var(--accent)] hover:underline">zurück zur Anmeldung</button>.
              </p>
            </div>
          ) : available ? (
          <>
          {!localEnabled && !privateTwin && <div className="mb-4 flex rounded-md bg-[color:var(--surface-2)] p-1 text-sm">
            <button
              onClick={() => setMode('signin')}
              className={`flex-1 rounded px-3 py-1.5 transition ${mode === 'signin' ? 'bg-[color:var(--accent)] text-white' : 'text-[color:var(--muted)]'}`}
            >Anmelden</button>
            <button
              onClick={() => setMode('signup')}
              className={`flex-1 rounded px-3 py-1.5 transition ${mode === 'signup' ? 'bg-[color:var(--accent)] text-white' : 'text-[color:var(--muted)]'}`}
            >Registrieren</button>
          </div>}

          <form onSubmit={submit} className="space-y-3">
            {mode === 'signup' && (
              <label className="block">
                <span className="text-xs text-[color:var(--muted)]">Name</span>
                <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </label>
            )}
            <label className="block">
              <span className="text-xs text-[color:var(--muted)]">E-Mail</span>
              <input className="input mt-1" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </label>
            <label className="block">
              <span className="text-xs text-[color:var(--muted)]">Passwort</span>
              <input className="input mt-1" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} />
            </label>

            {err && <div role="alert" className="text-xs text-[color:var(--color-omega-danger)]">{err}</div>}

            <button type="submit" className="btn btn-primary w-full" disabled={loading || (!supabaseReady && !localEnabled)}>
              {mode === 'signin' ? 'Anmelden' : 'Konto erstellen'}
            </button>
          </form>
          {supabaseReady && mode === 'signin' && <Link className="btn btn-ghost w-full" to="/login/passwort">Passwort vergessen?</Link>}

          {!localEnabled && <><div className="omega-divider my-4">&nbsp;</div>

          <div className="grid grid-cols-1 gap-2.5">
            <button
              onClick={async () => setErr((await oauth('google', privateTwin)).error ?? null)}
              disabled={!supabaseReady}
              className="flex items-center justify-center gap-2 rounded-lg border border-[color:var(--border)] bg-white px-3 py-2.5 text-sm font-medium text-[#1f1f1f] transition hover:bg-[#f5f5f5] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Mit Google anmelden
            </button>
          </div></>}
          </>
          ) : null}

          <div className="mt-4 text-center text-xs text-[color:var(--muted)]">
            Ohne Anmeldung weiter? <Link to="/plans" className="text-[color:var(--accent)] hover:underline">Lokal nutzen</Link>
          </div>

          <div className="mt-6 flex justify-center gap-4 text-[11px] text-[color:var(--muted)]">
            <Link to="/impressum" className="hover:text-[color:var(--fg)]">Impressum</Link>
            <Link to="/datenschutz" className="hover:text-[color:var(--fg)]">Datenschutz</Link>
            <Link to="/agb" className="hover:text-[color:var(--fg)]">AGB</Link>
          </div>
        </div>
      </div>
    </div>
    </MarketingLayout>
  )
}
