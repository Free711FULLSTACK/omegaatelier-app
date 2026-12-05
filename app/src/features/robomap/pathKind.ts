/** Ab diesem Abstand zweier Spurpunkte gilt die Strecke als Sprung (Neuorientierung, Datenlücke), nicht als Fahrt. */
export const JUMP_CM = 50

/**
 * Transferfahrten in der Tuya-Laserspur erkennen. Die Bridge liefert Rohwert/10 + Ursprung/10 je Achse;
 * das unterste Bit des Rohwerts von y markiert Transferstrecken (Anfahrt, Rückweg, Wechsel zwischen
 * Bereichen – in der Hersteller-App ausgeblendet, teils sogar außerhalb der Wände). Gesaugt wird nur auf
 * den übrigen Punkten. Ergebnis: 1 = Transfer. Bei Spuren ohne diese Kennung (Bits wechseln zufällig)
 * wird nichts markiert.
 */
export function transferMask(points: Array<[number, number]>, origin: [number, number] | null | undefined): Uint8Array {
  const n = points.length, out = new Uint8Array(n)
  if (!origin || n < 20) return out
  let flips = 0, prev = -1
  for (let i = 0; i < n; i++) {
    const ry = Math.round(points[i][1] * 10 - origin[1])
    const b = ry & 1
    out[i] = b
    if (prev >= 0 && b !== prev) flips++
    prev = b
  }
  // Zufällige Parität wechselt bei rund jedem zweiten Punkt; echte Kennungen kommen in Strecken
  if (flips / n > 0.15) out.fill(0)
  return out
}

/** Spur in zusammenhängende Saugstrecken teilen: Transferfahrten und Sprünge (> maxStep) trennen. */
export function cleanStretches(points: Array<[number, number]>, origin: [number, number] | null | undefined, maxStep: number): Array<Array<[number, number]>> {
  const tr = transferMask(points, origin), out: Array<Array<[number, number]>> = []
  let cur: Array<[number, number]> = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (tr[i]) { if (cur.length > 1) out.push(cur); cur = []; continue }
    const q = cur[cur.length - 1]
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) > maxStep) { if (cur.length > 1) out.push(cur); cur = [] }
    cur.push(p)
  }
  if (cur.length > 1) out.push(cur)
  return out
}
