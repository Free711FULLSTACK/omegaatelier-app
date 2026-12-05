import * as THREE from 'three'

/**
 * Freie Sichtachsen in der Stadt (Runde 5, Claude 22.11.2026).
 *
 * Die Kameraposen (presetPose) kennen die Stadt nicht. In Dresden landete der
 * Lageplan so mitten im Kirchenschiff der Frauenkirche — das Bild war nur noch
 * braune Unschärfe. CityModel meldet hier die Hüllquader der Nah-Gebäude
 * (citybuild.py, extras.omegaCity.buildings), und `unblockCityPose` biegt eine
 * Pose, deren Blick auf das Haus verdeckt ist, so wenig wie möglich um:
 * erst Azimut, dann Höhe, dann Abstand. Hüllquader sind konservativ — im
 * Zweifel wird die Kamera etwas höher gestellt, nie in ein Haus.
 */

interface Occluders {
  /** je Gebäude: minX, minZ, maxX, maxZ, maxY — Szenenkoordinaten */
  boxes: Float32Array
  n: number
  /** Grundstück in Szenenkoordinaten: x0, z0, x1, z1 */
  plot: [number, number, number, number]
}

let occ: Occluders | null = null
let version = 0
const listeners = new Set<() => void>()
const cache = new Map<string, THREE.Vector3>()

/** Mindestabstand der Kamera zu Fassaden/Dächern (m). */
const CLEARANCE = 1.8

/**
 * Von CityModel: `table` im Stadtrahmen ([minX, minZ, maxX, maxZ, maxY, istGebäude]),
 * Versatz Stadtrahmen → Szene (`ox`, `oz`) und das Grundstück in Szenenkoordinaten.
 * `null` beim Abbau der Stadt.
 */
export function setCityOccluders(table: number[][] | null, ox = 0, oz = 0, plot: [number, number, number, number] = [0, 0, 0, 0]): void {
  version++
  cache.clear()
  if (!table) {
    occ = null
  } else {
    const keep: number[] = []
    for (const t of table) {
      if (!t[5]) continue // Boden, Kai, Wasserkante
      const x0 = t[0] + ox, z0 = t[1] + oz, x1 = t[2] + ox, z1 = t[3] + oz, h = t[4]
      const w = x1 - x0, d = z1 - z0
      if (h < 2.5 || w * d > 6000) continue // Platten/Gelände, keine Gebäude
      keep.push(x0, z0, x1, z1, h)
    }
    occ = { boxes: Float32Array.from(keep), n: keep.length / 5, plot }
  }
  if (occ) listeners.forEach((fn) => fn())
}

/** Benachrichtigt, sobald Gebäudedaten da sind (Stadt geladen, Grundstück geändert) — nicht beim Abbau. */
export function onCityOccluders(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Anteil der Sichtlinie a→b, der in Gebäuden liegt; 1 = Kamera steckt in einem Gebäude. */
function blockedFraction(o: Occluders, a: THREE.Vector3, b: THREE.Vector3): number {
  const B = o.boxes, [px0, pz0, px1, pz1] = o.plot
  const inside = (x: number, y: number, z: number, m: number): boolean => {
    for (let k = 0; k < o.n; k++) {
      const i = k * 5
      if (y < B[i + 4] + m && x > B[i] - m && x < B[i + 2] + m && z > B[i + 1] - m && z < B[i + 3] + m) return true
    }
    return false
  }
  if (inside(b.x, b.y, b.z, CLEARANCE)) return 1
  const N = 40
  let hits = 0
  for (let s = 1; s < N; s++) {
    const f = s / N
    const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f
    if (x > px0 - 1 && x < px1 + 1 && z > pz0 - 1 && z < pz1 + 1) continue // eigenes Grundstück
    if (inside(x, y, z, 0)) hits++
  }
  return hits / N
}

/**
 * Gibt `pos` zurück, wenn der Blick von dort auf das Haus frei ist, sonst die
 * nächstgelegene freie Pose (gleiche Blickrichtung zum Ziel). Ohne Stadtdaten
 * unverändert.
 */
export function unblockCityPose(pos: THREE.Vector3, target: THREE.Vector3): THREE.Vector3 {
  const o = occ
  if (!o || !o.n) return pos
  const key = `${version}|${pos.x.toFixed(2)},${pos.y.toFixed(2)},${pos.z.toFixed(2)}|${target.x.toFixed(2)},${target.z.toFixed(2)}`
  const hit = cache.get(key)
  if (hit) return hit.clone()
  // Sichtlinie vom Haus (halbe Traufhöhe) zur Kamera.
  const eye = new THREE.Vector3(target.x, Math.max(target.y, 3.5), target.z)
  const dx = pos.x - target.x, dy = pos.y - target.y, dz = pos.z - target.z
  const R = Math.hypot(dx, dy, dz)
  const az0 = Math.atan2(dx, dz)
  const el0 = Math.asin(Math.min(1, Math.max(-1, dy / (R || 1))))
  type Cand = { pos: THREE.Vector3; pref: number }
  const cands: Cand[] = []
  // Vorliebe: lieber steiler als näher — ein Lageplan soll Umgebung zeigen;
  // Heranrücken (rs < 1) kostet am meisten, Zurücktreten wenig.
  for (const daz of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.25, -1.25]) {
    for (const del of [0, 0.12, 0.25, 0.4, 0.55]) {
      const el = Math.min(1.3, el0 + del)
      for (const rs of [1, 0.82, 0.68, 1.2]) {
        const r = R * rs, hr = r * Math.cos(el)
        cands.push({
          pos: new THREE.Vector3(target.x + hr * Math.sin(az0 + daz), target.y + r * Math.sin(el), target.z + hr * Math.cos(az0 + daz)),
          pref: Math.abs(daz) * 0.8 + del * 1.0 + (rs < 1 ? (1 - rs) * 2.2 : (rs - 1) * 0.6),
        })
      }
    }
  }
  cands.sort((p, q) => p.pref - q.pref)
  let best = pos, bestCost = Infinity
  for (const c of cands) {
    const f = blockedFraction(o, eye, c.pos)
    const cost = (f > 0 ? 10 + f * 10 : 0) + c.pref
    if (cost < bestCost) { best = c.pos; bestCost = cost }
    if (f === 0) break // nach Vorliebe sortiert: die erste freie Pose ist die beste
  }
  if (cache.size > 48) cache.clear()
  cache.set(key, best.clone())
  return best.clone()
}
