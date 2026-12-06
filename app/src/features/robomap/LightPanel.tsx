/**
 * LightPanel — Licht direkt über Govee/SwitchBot (Runde 18, Claude).
 *
 * Statt Apple-Kurzbefehlen (laufen nur auf dem iPhone) schaltet das Panel die Lichter
 * direkt über die vorhandene Edge Function `private-connections`. Die Liste kommt live
 * aus der Verbindung — keine fest eingetragenen Gerätenamen. Ohne Anmeldung oder ohne
 * verbundene Lichter bleibt das Panel unsichtbar. Darunter die Kurzbefehl-Szenen fürs iPhone.
 */
import { useEffect, useState } from 'react'
import { Lightbulb, LightbulbOff, Moon, Tv } from 'lucide-react'
import { connections, type Device } from '@/components/twin/connections'
import { LIGHT_SCENES, sceneUrl, canRunShortcuts } from './scenes'

const isLight = (d: Device) => d.group === 'light' || /licht|lampe|light|leuchte|baum|stick|spiegel|led/i.test(d.name)
type Power = 'on' | 'off' | null

export function LightPanel({ onSay }: { onSay: (text: string, tone?: 'ok' | 'err') => void }) {
  const [lights, setLights] = useState<Device[]>([])
  const [power, setPower] = useState<Record<string, Power>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let alive = true
    connections.devices()
      .then(({ devices }) => { if (alive) setLights(devices.filter((d) => isLight(d) && d.controls.includes('on') && d.controls.includes('off'))) })
      .catch(() => { /* nicht angemeldet oder keine Verbindung → Panel bleibt aus */ })
      .finally(() => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [])

  const key = (d: Device) => d.source + ':' + d.id
  async function set(list: Device[], to: 'on' | 'off', label: string) {
    setBusy(label)
    const res = await Promise.allSettled(list.map((d) => connections.command(d, to)))
    const ok = list.filter((_, i) => res[i].status === 'fulfilled')
    setPower((p) => ({ ...p, ...Object.fromEntries(ok.map((d) => [key(d), to])) }))
    setBusy(null)
    if (ok.length < list.length) onSay(`${list.length - ok.length} von ${list.length} Lichtern haben nicht reagiert.`, 'err')
  }

  const shortcuts = canRunShortcuts()
  if (!loaded && !shortcuts) return null
  if (loaded && !lights.length && !shortcuts) return null

  return (
    <section className="rm-panel rm-lights">
      <h3><span>Licht</span><small>{lights.length ? `${lights.length} Lichter` : 'Kurzbefehle'}</small></h3>
      {lights.length > 0 && <>
        <div className="rm-light-all">
          <button onClick={() => void set(lights, 'on', 'all-on')} disabled={!!busy}><Lightbulb size={15} />Alle an</button>
          <button onClick={() => void set(lights, 'off', 'all-off')} disabled={!!busy}><LightbulbOff size={15} />Alle aus</button>
        </div>
        <ul className="rm-light-list">
          {lights.map((d) => {
            const p = power[key(d)] ?? null
            return (
              <li key={key(d)}>
                <span title={d.name}>{d.name}</span>
                <div className="rm-seg" role="group" aria-label={d.name}>
                  <button aria-pressed={p === 'on'} disabled={!!busy} onClick={() => void set([d], 'on', key(d))}>An</button>
                  <button aria-pressed={p === 'off'} disabled={!!busy} onClick={() => void set([d], 'off', key(d))}>Aus</button>
                </div>
              </li>
            )
          })}
        </ul>
      </>}
      {shortcuts && <>
        {lights.length > 0 && <p className="rm-light-sub">Szenen (Kurzbefehle, iPhone)</p>}
        <div className="rm-scene-row">{LIGHT_SCENES.map((sc) => (
          <a key={sc.name} className="rm-scene" href={sceneUrl(sc.name)} title={`Kurzbefehl „${sc.name}“ ausführen`}>
            {sc.icon === 'tv' ? <Tv size={15} /> : sc.icon === 'moon' ? <Moon size={15} /> : <LightbulbOff size={15} />}<span>{sc.label}</span>
          </a>
        ))}</div>
      </>}
    </section>
  )
}
