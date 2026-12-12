import type { Floor } from '@/types'
import type { RoboSim, CleanPlan } from './model'

/** Fahrt im Worker berechnen; ohne Worker (oder bei Fehler darin) im Hauptfaden. */
export function computeRoboSim(floor: Floor, title: string, plan?: CleanPlan, signal?: AbortSignal): Promise<RoboSim> {
  const local = () => import('./model').then((m) => {
    signal?.throwIfAborted()
    return m.buildRoboSim(floor, title, plan)
  })
  return new Promise<RoboSim>((resolve, reject) => {
    signal?.throwIfAborted()
    let w: Worker | null = null
    try { w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) } catch { w = null }
    if (!w) { local().then(resolve, reject); return }
    const done = () => { signal?.removeEventListener('abort', abort); w?.terminate() }
    const abort = () => { done(); reject(signal?.reason) }
    signal?.addEventListener('abort', abort, { once: true })
    w.onmessage = (e: MessageEvent<{ sim?: RoboSim; error?: string }>) => {
      done()
      if (e.data.sim) resolve(e.data.sim)
      else reject(new Error(e.data.error || 'Die Karte konnte nicht berechnet werden.'))
    }
    w.onerror = () => { done(); local().then(resolve, reject) }
    try { w.postMessage({ floor: JSON.parse(JSON.stringify(floor)) as Floor, title, plan: plan ? JSON.parse(JSON.stringify(plan)) : undefined }) }
    catch (error) { done(); reject(error) }
  })
}
