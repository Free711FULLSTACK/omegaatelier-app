import { useState } from 'react'
import { Lightbulb, LightbulbOff, Undo2 } from 'lucide-react'
import './light-controls.css'

function emptySettings() {
  return {
    levels: new Map<string, number>(),
    previous: new Map<string, number | undefined>(),
    muted: new Map<string, string[]>(),
  }
}

/** Local, temporary adjustments for either rooms (demo) or luminaires (twin).
 * An absent level means use the original scene, including mixed fixtures. */
export function useLightControls(floorId: string) {
  const [settings, setSettings] = useState(emptySettings)
  function change(ids: readonly string[], level: number | 'restore', floorAction = false) {
    setSettings(current => {
      const levels = new Map(current.levels)
      const previous = new Map(current.previous)
      const muted = new Map(current.muted)
      if (floorAction && level === 0) muted.set(floorId, [...ids])
      else muted.delete(floorId)
      for (const id of ids) {
        if (level === 0 && levels.get(id) !== 0) previous.set(id, levels.get(id))
        const next = level === 'restore' ? previous.has(id) ? previous.get(id) : 60 : level
        if (next === undefined) levels.delete(id)
        else levels.set(id, next)
        if (level !== 0) previous.delete(id)
      }
      return { levels, previous, muted }
    })
  }
  return {
    levels: settings.levels,
    reset: () => setSettings(emptySettings()),
    dim: (id: string, value: number) => change([id], value),
    toggle: (id: string, on: boolean) => change([id], on ? 0 : 'restore'),
    floor: {
      muted: settings.muted.get(floorId),
      change,
    },
  }
}

export function FloorLights({ controls, all, lit }: {
  controls: ReturnType<typeof useLightControls>['floor']
  all: string[]
  lit: string[]
}) {
  if (!all.length) return null
  const { muted, change } = controls
  const Icon = lit.length ? LightbulbOff : muted ? Undo2 : Lightbulb
  const label = lit.length ? 'Alle Lichter aus' : muted ? 'Licht wie zuvor' : 'Alle Lichter an'
  return (
    <button className="sh-floor-action" onClick={() => {
      if (lit.length) change(lit, 0, true)
      else if (muted) change(muted, 'restore', true)
      else change(all, 60, true)
    }} aria-label={label + ' auf dieser Etage'} title={label + ' auf dieser Etage'}>
      <Icon aria-hidden size={16} />{label}
    </button>
  )
}
