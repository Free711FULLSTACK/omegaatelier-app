import { useAuthStore } from '@/store/useAuthStore'

export async function api(action: string, owner: string, signal: AbortSignal, id?: string, credentials?: {token: string; secret: string}, command?:unknown) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(18000)])
  const robot = action === 'bridge-command' || action === 'robot-state'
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
      .catch(e => {
        if (e.name === 'AbortError' || !robot) throw e
        throw Error('Das Zugriffsticket konnte nicht angefordert werden. Prüfe deine Internetverbindung.')
      })
    if (!grant.ok) {
      if (grant.status === 401 || grant.status === 403) throw Error('Zugriffsticket abgelehnt. Melde dich erneut mit dem bestätigten Eigentümerkonto an.')
      throw Error('Die Website kann gerade kein Zugriffsticket für den Mac ausstellen.')
    }
    const ticket = (await grant.json().catch(() => null))?.ticket
    if (typeof ticket !== 'string' || !ticket) throw Error('Die Website hat kein gültiges Zugriffsticket ausgestellt.')
    authorization = 'Mac '+ticket
    endpoint = 'http://127.0.0.1:42920'+endpoint
  }
  const payload = credentials ?? command
  let response: Response
  try {
    response = await fetch(endpoint, {method: payload !== undefined || ['start','pause','home'].includes(action) ? 'POST' : 'GET',
      headers: { Authorization:authorization, ...(payload !== undefined && { 'Content-Type':'application/json' }) },
      body: payload !== undefined ? JSON.stringify(payload) : undefined, cache:'no-store', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', signal,
    })
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || !endpoint.includes(':42920')) throw e
    if (robot && signal.aborted) throw Error('Keine Bestätigung vom Mac. Prüfe den Gerätestatus vor einem neuen Versuch.')
    throw Error('Private Mac-Vorschau nicht erreichbar. Öffne „Privates Atelier starten“ auf dem Mac und prüfe den lokalen Netzwerkzugriff.')
  }
  if (response.status === 403 || response.status === 401) throw Error(local ? 'Der Mac hat diesen Kontozugriff abgelehnt.' : 'Der Mac hat das Zugriffsticket abgelehnt. Prüfe die Anmeldung und die private Vorschau.')
  if (robot && [502, 503, 504].includes(response.status)) throw Error('Keine Bestätigung von der Bridge. Prüfe, ob die HomeRun-Bridge läuft und Staubi erreichbar ist.')
  if (!response.ok || !response.headers.get('content-type')?.includes(action === 'photo' ? 'image/jpeg' : 'application/json')) throw Error('Der lokale Dienst konnte die Anfrage nicht ausführen.')
  return response
}
