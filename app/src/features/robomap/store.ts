import { create } from 'zustand'
import { newState, type Phase, type SimState, type V2 } from './model'
import type { AlignT } from './align'

export type View = 'orbit' | 'top' | 'follow'
export interface Layers { path: boolean; lidar: boolean; dust: boolean; heat: boolean; furniture: boolean; labels: boolean; wet: boolean }

/** Was die Oberfläche anzeigt — ca. 10× pro Sekunde aus der Szene nachgeführt. */
export interface RoboHud {
  t: number; s: number; x: number; y: number; phase: Phase; room: number; battery: number; pa: number; carpet: boolean; points: number
  /** Tank (ml), Wischstufe 0–3, Saugstufe 0–4, gereinigte Fläche (m²) */
  water: number; mop: number; fan: number; area: number
  playing: boolean; speed: number; view: View; director: boolean; layers: Layers
  focus: number | null; focusAt: number
  /** Live: gewählte Räume (Index), Fahrziel, Rückrufe der Szene */
  sel: number[]; target: V2 | null
  pick: ((room: number, p: V2) => void) | null
  goto: ((p: V2) => void) | null
  /** Ausrichten: Überlagerung der Laserpunkte (Roboter-cm) mit der aktuellen Abbildung */
  alignOn: boolean; alignT: AlignT | null; alignPts: Float32Array | null
  set: (p: Partial<RoboHud>) => void
  toggle: (k: keyof Layers) => void
}

export const DEFAULT_LAYERS: Layers = { path: true, lidar: true, dust: true, heat: false, furniture: true, labels: true, wet: true }

export const useRobo = create<RoboHud>((set) => ({
  t: 0, s: 0, x: 0, y: 0, phase: 'map', room: -1, battery: 100, pa: 0, carpet: false, points: 0, water: 240, mop: 0, fan: 0, area: 0,
  playing: true, speed: 1, view: 'orbit', director: true, layers: { ...DEFAULT_LAYERS },
  focus: null, focusAt: 0,
  sel: [], target: null, pick: null, goto: null,
  alignOn: false, alignT: null, alignPts: null,
  set: (p) => set(p),
  toggle: (k) => set((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } })),
}))

/** Veränderlicher Laufzeitstand, den die Szenenteile jedes Bild lesen (kein React-Zustand). */
export interface Live {
  t: number
  display: number
  heading: number
  mapT: number
  st: SimState
  lidarA: number
  /** Radar: letzte Umdrehung, je Strahl [Winkel relativ zur Fahrtrichtung, Abstand m] */
  radar: Float32Array
  radarHead: number
  points: number
  reset: number
  /** Kartierung überspringen: Punktwolke im Schnelllauf nachrechnen */
  skipTo: number | null
  /** Live: Phase, die die Szene zeigt (null = aus der Zeitachse) */
  robotPhase: Phase | null
  /** Live: Position unbekannt → Roboter ausblenden */
  hidden: boolean
  /** Live: Akku aus dem Gerät */
  battery: number
}
export const RADAR_N = 720
export function newLive(): Live {
  return { t: 0, display: 0, heading: 0, mapT: 0, st: newState(), lidarA: 0, radar: new Float32Array(RADAR_N * 2), radarHead: 0, points: 0, reset: 0, skipTo: null, robotPhase: null, hidden: false, battery: 100 }
}
