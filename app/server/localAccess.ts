import { matchesOwner } from '../src/lib/auth/owner'

export const siteOrigins = new Set(['https://omegaatelier.de', 'https://www.omegaatelier.de','https://omegaatelier.pages.dev'])
const encoder = new TextEncoder()
const noStore = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' }

export async function confirmedOwner(auth: string, authUrl: string, publicKey: string) {
  if (!/^Bearer \S+$/.test(auth)) return null
  const result = await fetch(new URL('/auth/v1/user', authUrl), {
    headers: { Authorization: auth, apikey: publicKey }, redirect: 'manual', signal: AbortSignal.timeout(8000),
  })
  if (!result.ok) {
    if (result.status >= 500) throw Error('auth unavailable')
    return null
  }
  const user = await result.json()
  return await matchesOwner(user) && typeof user.id === 'string' && user.id ? user.id as string : null
}

async function signingKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign','verify'])
}
const to64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const from64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0))

// The Mac receives a short-lived, single-action ticket. The cloud never sees the map or the device response.
export async function localAccess(request: Request, env: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; MAC_TICKET_KEY: string }) {
  const fail = (status: number) => new Response(null, {status, headers: noStore})
  const url = new URL(request.url)
  if (request.method !== 'POST' || !siteOrigins.has(url.origin) || request.headers.get('origin') !== url.origin) return fail(403)
  const auth = request.headers.get('authorization') || ''
  if (!auth) return fail(401)
  const action = url.searchParams.get('action') || ''
  if (!['floor','map','overview','photo','devices','status','robot-state','robot-pos','robot-runs','robot-run','start','pause','home','bridge-command'].includes(action)) return fail(400)
  const id = url.searchParams.get('id') || ''
  if (id.length > 80) return fail(400)
  if (!env.MAC_TICKET_KEY || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return fail(503)
  try {
    const uid = await confirmedOwner(auth, env.SUPABASE_URL, env.SUPABASE_ANON_KEY)
    if (!uid) return fail(403)
    const claim = {uid, action, id, origin:url.origin, expires:Date.now()+45000, nonce:crypto.randomUUID()}
    const bytes = encoder.encode(JSON.stringify(claim))
    const sig = await crypto.subtle.sign('HMAC', await signingKey(env.MAC_TICKET_KEY), bytes)
    return Response.json({ ticket: to64(bytes)+'.'+to64(new Uint8Array(sig)) }, { headers:noStore })
  } catch { return fail(503) }
}

// Runde 18 (Claude): Mac- und Cloudflare-Uhr laufen nie exakt gleich (gemessen: Mac 116 ms hinten).
// Ohne Toleranz scheiterte jedes Ticket, das schneller als die Abweichung ankam → 403 auf dem Mac.
const CLOCK_SKEW_MS = 30000

export async function readTicket(request: Request, secret: string, used: Map<string,number>) {
  const value = request.headers.get('authorization') ?? ''
  if (!secret || !value.startsWith('Mac ') || value.length > 3000) return null
  try {
    const [body,signature] = value.slice(4).split('.')
    const bytes = from64(body)
    if (!await crypto.subtle.verify('HMAC', await signingKey(secret), from64(signature), bytes)) return null
    const c = JSON.parse(new TextDecoder().decode(bytes)), url = new URL(request.url), now = Date.now()
    for (const [k,v] of used) if (v <= now) used.delete(k)
    if (!siteOrigins.has(c.origin) || c.origin !== request.headers.get('origin') ||
        c.expires <= now || c.expires > now + 45000 + CLOCK_SKEW_MS || typeof c.uid !== 'string' ||
        c.action !== url.searchParams.get('action') || c.id !== (url.searchParams.get('id') || '') || used.has(c.nonce)) return null
    used.set(c.nonce,c.expires)
    return c.uid as string
  } catch { return null }
}
