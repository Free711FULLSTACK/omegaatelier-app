import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { MarketingLayout } from '@/components/marketing/Marketing'
import { supabase, supabaseReady } from '@/lib/supabase'
import { useAuthStore } from '@/store/useAuthStore'

export function PasswordRecoveryPage() {
  const { user, initialized } = useAuthStore()
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [done,setDone] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setNotice('')
    try {
      if (user) {
        const {error} = await supabase.auth.updateUser({password})
        if (error) throw error
        setPassword(''); setDone(true); setNotice('Dein neues Passwort wurde gespeichert.')
      } else {
        const redirectTo = new URL(import.meta.env.BASE_URL+'login/passwort',location.origin).href
        const {error} = await supabase.auth.resetPasswordForEmail(email.trim(), {redirectTo})
        if (error) throw error
        setNotice('Wenn zu dieser Adresse ein Konto besteht, erhältst du eine E-Mail. Öffne den Link, um dein Passwort zu ändern.')
      }
    } catch (e) {
      setNotice(e instanceof Error && e.message.includes('rate limit') ? 'Bitte warte einen Moment, bevor du es erneut versuchst.' : 'Das hat nicht geklappt. Prüfe deine Verbindung und versuche es erneut.')
    } finally { setBusy(false) }
  }
  return <MarketingLayout title="Passwort zurücksetzen"><div className="oa-auth-shell oa-wrap"><section className="oa-auth-content">
    <h1>Passwort zurücksetzen</h1>
    {!supabaseReady ? <p>Die Cloud-Anmeldung ist hier nicht eingerichtet.</p> : !initialized ? <p>Deine Sitzung wird geprüft …</p> : !done && <form className="surface p-6 space-y-3" onSubmit={submit}>
      {user ? <><p>Neues Passwort für <strong>{user.email}</strong></p><label>Neues Passwort<input className="input" type="password" autoComplete="new-password" value={password} minLength={8} required onChange={e=>setPassword(e.target.value)}/></label></>
      : <label>E-Mail deines Atelier-Kontos<input className="input" type="email" autoComplete="email" value={email} required onChange={e=>setEmail(e.target.value)}/></label>}
      <button className="btn btn-primary" disabled={busy}>{user?'Passwort speichern':'Link per E-Mail anfordern'}</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    <Link className="btn btn-outline" to={done?'/app/profil':'/login'}>{done?'Zum Profil':'Zur Anmeldung'}</Link>
  </section></div></MarketingLayout>
}
