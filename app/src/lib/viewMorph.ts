/**
 * viewMorph.ts — Übergang 2D → 3D ohne Schnitt (Claude, Runde 15).
 *
 * Beim Wechsel vom Grundriss in die 3D-Ansicht merkt sich dieses Modul den
 * Ausschnitt des 2D-Editors (Zoom/Versatz). Die 3D-Kamera startet dann genau
 * dort, senkrecht über dem Plan mit sehr engem Objektiv — dasselbe Bild wie der
 * Fotoplan — und öffnet sich per Dolly-Zoom ins Puppenhaus: Der Grundriss
 * „richtet sich auf", statt dass die Ansicht hart umschaltet.
 *
 * Rein und rendererfrei: nur Zustand und Mathematik. Der Renderer (CameraFit)
 * fragt den Auftrag einmal ab und rechnet die Kamerapose je Bild hier aus.
 */

export interface PlanViewport { zoom: number; offsetX: number; offsetY: number }

interface Armed { viewport: PlanViewport; at: number }

let armed: Armed | null = null

/** Länger darf der 3D-Aufbau nicht dauern, sonst wäre der Anschluss an das 2D-Bild verloren. */
const MAX_AGE_MS = 6000

/** Beim Umschalten 2D → 3D aufrufen. */
export function armPlanMorph(viewport: PlanViewport): void {
  armed = { viewport: { ...viewport }, at: performance.now() }
}

/** Verwirft einen offenen Auftrag (z. B. Wechsel in eine andere Ansicht). */
export function disarmPlanMorph(): void {
  armed = null
}

/** Einmalig abholen; danach ist der Auftrag verbraucht. */
export function consumePlanMorph(now = performance.now()): PlanViewport | null {
  const a = armed
  armed = null
  if (!a || now - a.at > MAX_AGE_MS) return null
  return a.viewport
}

/** Objektiv am Start: eng genug, dass der Plan fast verzerrungsfrei wie die 2D-Zeichnung wirkt. */
export const MORPH_START_FOV = 6

export interface Vec3 { x: number; y: number; z: number }

export interface MorphSpec {
  /** Planmitte des 2D-Ausschnitts in Weltmetern (x, z). */
  startTarget: Vec3
  /** Sichtbare Höhe des 2D-Ausschnitts in Metern. */
  startVisH: number
  endTarget: Vec3
  endPos: Vec3
  endFov: number
}

/** Startausschnitt aus 2D-Viewport (Pixel pro cm + Versatz) und Zeichenflächengröße. */
export function morphStartFromViewport(vp: PlanViewport, size: { width: number; height: number }): { target: Vec3; visH: number } {
  const zoom = Math.max(1e-4, vp.zoom)
  return {
    target: { x: (size.width / 2 - vp.offsetX) / zoom / 100, y: 0, z: (size.height / 2 - vp.offsetY) / zoom / 100 },
    visH: size.height / (zoom * 100),
  }
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Token `omega`: cubic-bezier(0.22, 0.61, 0.36, 1), numerisch gelöst. */
export function easeOmega(t: number): number {
  t = clamp01(t)
  const x1 = 0.22, y1 = 0.61, x2 = 0.36, y2 = 1
  const bx = (s: number) => 3 * x1 * s * (1 - s) ** 2 + 3 * x2 * s * s * (1 - s) + s ** 3
  const by = (s: number) => 3 * y1 * s * (1 - s) ** 2 + 3 * y2 * s * s * (1 - s) + s ** 3
  let lo = 0, hi = 1, s = t
  for (let i = 0; i < 22; i++) { s = (lo + hi) / 2; if (bx(s) < t) lo = s; else hi = s }
  return by(s)
}
const smooth = (a: number, b: number, t: number) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x) }

export interface MorphPose { pos: Vec3; target: Vec3; fov: number; /** Abstand Kamera–Ziel */ radius: number }

/**
 * Pose zum Fortschritt t ∈ [0, 1].
 *
 * Phase 1 (bis ~60 %): Dolly-Zoom — das Objektiv öffnet sich, die Kamera fährt so
 * heran, dass der Plan gleich groß bleibt; die Wände wachsen sichtbar in die Höhe.
 * Phase 2 (ab ~30 %, überlappend): Neigen und Drehen auf die Puppenhaus-Pose.
 */
export function morphPose(spec: MorphSpec, t: number): MorphPose {
  const e = easeOmega(t)
  const fovT = smooth(0, 0.62, e)
  const fov = MORPH_START_FOV * Math.pow(spec.endFov / MORPH_START_FOV, fovT)
  const target = {
    x: lerp(spec.startTarget.x, spec.endTarget.x, e),
    y: lerp(spec.startTarget.y, spec.endTarget.y, e),
    z: lerp(spec.startTarget.z, spec.endTarget.z, e),
  }
  // Endpose relativ zum Ziel in Kugelkoordinaten
  const ex = spec.endPos.x - spec.endTarget.x, ey = spec.endPos.y - spec.endTarget.y, ez = spec.endPos.z - spec.endTarget.z
  const r1 = Math.max(0.5, Math.hypot(ex, ey, ez))
  const phi1 = Math.acos(Math.min(1, Math.max(-1, ey / r1))) // 0 = senkrecht von oben
  const theta1 = Math.atan2(ex, ez) // 0 = Kamera auf +Z (Süden), Bildoben = −Z wie im 2D-Plan
  // Draufsicht: Abstand, bei dem der 2D-Ausschnitt bei aktuellem Objektiv das Bild füllt
  const rTop = spec.startVisH / (2 * Math.tan((fov * Math.PI) / 360))
  const tilt = smooth(0.28, 1, e)
  const radius = lerp(rTop, r1, smooth(0.45, 1, e))
  const phi = lerp(0.0015, phi1, tilt)
  // kürzester Drehweg von 0 nach theta1
  const dTheta = Math.atan2(Math.sin(theta1), Math.cos(theta1))
  const theta = dTheta * tilt
  const sp = Math.sin(phi)
  return {
    pos: { x: target.x + radius * sp * Math.sin(theta), y: target.y + radius * Math.cos(phi), z: target.z + radius * sp * Math.cos(theta) },
    target,
    fov,
    radius,
  }
}
