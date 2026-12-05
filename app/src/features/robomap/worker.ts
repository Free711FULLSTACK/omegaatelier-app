/** Rechnet die Saugroboter-Fahrt im Hintergrund; Ergebnis mit übertragenen Puffern zurück. */
import { buildRoboSim, type RoboSim, type CleanPlan } from './model'
import type { Floor } from '@/types'

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ floor: Floor; title: string; plan?: CleanPlan }>) => void) | null
  postMessage: (msg: unknown, transfer?: Transferable[]) => void
}

ctx.onmessage = (e) => {
  try {
    const sim: RoboSim = buildRoboSim(e.data.floor, e.data.title, e.data.plan)
    const arrs = [sim.seen, sim.clear, sim.dirt, sim.roomGrid, sim.kt, sim.kx, sim.ky, sim.kh, sim.ks, sim.kk, sim.kr, sim.kp, sim.kc, sim.kb, sim.kpa, sim.krev,
      sim.kw, sim.km, sim.kf, sim.ka, sim.dust.x, sim.dust.y, sim.dust.size, sim.dust.collect, sim.dust.tone]
    const bufs = arrs.filter(Boolean).map((a) => a!.buffer as ArrayBuffer)
    ctx.postMessage({ sim }, [...new Set(bufs)])
  } catch (err) {
    ctx.postMessage({ error: (err as Error).message || 'Die Karte konnte nicht berechnet werden.' })
  }
}
