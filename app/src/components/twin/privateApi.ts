import { useAuthStore } from '@/store/useAuthStore'

export async function api(action: string, owner: string, signal: AbortSignal, id?: string, credentials?: {token: string; secret: string}, command?:unknown) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(18000)])
  const { session } = useAuthStore.getState()
  if (!session || session.user.id !== owner) throw Error('Bitte melde dich erneut an.')
  const query = new URLSearchParams({action})
  if (id) query.set('id',id)
  const local = ['127.0.0.1','localhost'].includes(location.hostname)
  let authorization = 'Bearer '+session.access_token
  let endpoint = '/api/private-switchbot?'+query
  if (!local) {
    if (credentials || !['https://omegaatelier.de','https://www.omegaatelier.de','https://omegaatelier.pages.dev'].includes(location.origin)) throw Error('Öffne dafür die Vorschau auf deinem Mac.')
    const grant = await fetch('/api/local-access?'+query, {method:'POST', headers:{ Authorization:authorization }, signal, cache:'no-store', redirect:'error'})
    if (!grant.ok) throw Error(grant.status === 401 || grant.status === 403 ? 'Bitte melde dich mit deinem bestätigten Eigentümerkonto an.' : 'Die lokale Verbindung ist gerade nicht verfügbar.')
    const { ticket } = await grant.json()
    authorization = 'Mac '+ticket
    endpoint = 'http://127.0.0.1:42920'+endpoint
  }
  const payload = credentials ?? command
  // Runde 18 (Claude): Läuft die private Mac-Vorschau (Port 42920) nicht, meldete der Browser nur
  // „Failed to fetch“. Jetzt mit konkretem Hinweis, was zu starten ist.
  let response: Response
  try {
    response = await fetch(endpoint, {method: payload !== undefined || ['start','pause','home'].includes(action) ? 'POST' : 'GET',
      headers: { Authorization:authorization, ...(payload !== undefined && { 'Content-Type':'application/json' }) },
      body: payload !== undefined ? JSON.stringify(payload) : undefined, cache:'no-store', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', signal,
    })
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || !endpoint.includes(':42920')) throw e
    throw Error('Die private Mac-Vorschau läuft nicht. Starte „Privates Atelier starten“ (Ordner app/macos) und versuche es erneut.')
  }
  if (response.status === 403 || response.status === 401) throw Error('Der Mac hat diesen Kontozugriff abgelehnt.')
  if (!response.ok || !response.headers.get('content-type')?.includes(action === 'photo' ? 'image/jpeg' : 'application/json')) throw Error('Der lokale Dienst konnte die Anfrage nicht ausführen.')
  return response
}
