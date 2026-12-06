/**
 * Eigene Geräteverbindungen (SwitchBot, Govee) über die Edge Function `private-connections`.
 * Schlüssel werden nur dorthin gesendet und nie wieder an einen Browser ausgegeben (Claude, Runde 15).
 */
import { supabase, supabaseReady } from '@/lib/supabase'

export type Source = 'switchbot' | 'govee'
export type Control = 'on' | 'off' | 'press' | 'volumeUp' | 'volumeDown' | 'channelUp' | 'channelDown' | 'brightnessUp' | 'brightnessDown' | 'brightness' | 'color'
export interface Device {
  source: Source
  id: string
  sku?: string
  name: string
  type: string
  ir?: boolean
  door?: boolean
  group: 'hub' | 'door' | 'bot' | 'sensor' | 'tv' | 'light' | 'ir'
  controls: Control[]
}
export interface Overview { switchbot: { connected: boolean; since?: string; devices?: number }; govee: { connected: boolean; since?: string; devices?: number } }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabaseReady) throw Error('Cloud-Anmeldung ist hier nicht eingerichtet.')
  const { data, error } = await supabase.functions.invoke('private-connections', { body })
  if (error) {
    let message = 'Der Verbindungsdienst ist gerade nicht erreichbar.'
    try { const res = (error as { context?: Response }).context; const j = res ? await res.json() : null; if (j?.error) message = j.error } catch { /* Text bleibt */ }
    throw Error(message)
  }
  return data as T
}

export const connections = {
  overview: () => call<Overview>({ action: 'overview' }),
  connectSwitchBot: (token: string, secret: string) => call<{ connected: boolean; devices: number }>({ action: 'connect', kind: 'switchbot', token, secret }),
  connectGovee: (key: string) => call<{ connected: boolean; devices: number }>({ action: 'connect', kind: 'govee', key }),
  disconnect: (kind: Source) => call<{ connected: boolean }>({ action: 'disconnect', kind }),
  devices: () => call<{ devices: Device[]; problems: string[] }>({ action: 'devices' }),
  status: (d: Device) => call<{ values: Record<string, string | number | boolean> }>({ action: 'status', source: d.source, id: d.id, sku: d.sku }),
  command: (d: Device, command: Control, extra: { value?: string | number; confirm?: string } = {}) =>
    call<{ ok: boolean }>({ action: 'command', source: d.source, id: d.id, sku: d.sku, command, ...extra }),
}

/** Raumvorschlag aus dem Gerätenamen (der Nutzer kann ihn ändern). */
export function guessRoom(name: string, rooms: Array<{ id: string; name: string }>): string | null {
  const n = name.toLowerCase()
  const rules: Array<[RegExp, RegExp]> = [
    [/lichterbaum|lichterzweig/, /flur|eingang|diele/],
    [/steh(lampe|leuchte)/, /ess/],
    [/t(ü|ue)r|summer|flur|eingang|garderobe|diele/, /flur|eingang|diele/],
    [/bad|spiegel|dusche|wc|lightstick/, /bad/],
    [/schlaf|bett|nacht/, /schlaf/],
    [/fernseh|tv|wohn|sofa|couch/, /wohn/],
    [/k(ü|ue)che|herd|kochen/, /k(ü|ue)che/],
    [/ess|tisch/, /ess/],
  ]
  for (const [dev, room] of rules) if (dev.test(n)) { const r = rooms.find((x) => room.test(x.name.toLowerCase())); if (r) return r.id }
  return null
}
