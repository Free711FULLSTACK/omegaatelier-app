/**
 * Roboterkarte → Grundriss. Aus den Laserräumen eines echten Roboters entsteht ein
 * sauberer OmegaAtelier-Plan: Räume als begradigte Polygone, Wände als gerade Stücke
 * (innen zwischen zwei Räumen, außen am Rand), Türen dort, wo der Laser in einer
 * Innenwand eine Lücke sieht, Fenster bei Lücken in Außenwänden.
 * Koordinaten bleiben im Roboter-Raster (cm) → Ausrichtung ist die Identität.
 */
import type { Floor, Room, Wall } from '@/types'
import type { RoboSim, V2 } from './model'
import { robotSamples, type AlignT } from './align'

export const IDENTITY: AlignT = { th: 0, s: 1, tx: 0, ty: 0, mir: false }

const rot = (p: V2, a: number): V2 => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) })
const dst = (a: V2, b: V2) => Math.hypot(a.x - b.x, a.y - b.y)

function segDist(p: V2, a: V2, b: V2) {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy
  const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}
function dpOpen(pts: V2[], tol: number): V2[] {
  if (pts.length < 3) return pts.slice()
  const a = pts[0], b = pts[pts.length - 1]
  let idx = -1, dmax = 0
  for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i], a, b); if (d > dmax) { dmax = d; idx = i } }
  if (dmax <= tol) return [a, b]
  return dpOpen(pts.slice(0, idx + 1), tol).slice(0, -1).concat(dpOpen(pts.slice(idx), tol))
}
function dpRing(ring: V2[], tol: number): V2[] {
  let far = 0, fd = -1
  for (let i = 1; i < ring.length; i++) { const d = dst(ring[0], ring[i]); if (d > fd) { fd = d; far = i } }
  const A = dpOpen(ring.slice(0, far + 1), tol), B = dpOpen(ring.slice(far).concat([ring[0]]), tol)
  return A.slice(0, -1).concat(B.slice(0, -1))
}

/** Kanten nahe 0°/90° auf Achsen legen, Nachbarn gleicher Lage verschmelzen, Ecken neu schneiden. */
function ortho(poly: V2[], snapDeg = 14): V2[] {
  type E = { a: V2; b: V2; k: 'H' | 'V' | 'D'; c: number; len: number }
  let es: E[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], len = dst(a, b)
    if (len < 0.5) continue
    const ang = Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI)
    const h = Math.min(ang, 180 - ang) < snapDeg, v = Math.abs(ang - 90) < snapDeg
    es.push({ a, b, k: h ? 'H' : v ? 'V' : 'D', c: h ? (a.y + b.y) / 2 : v ? (a.x + b.x) / 2 : 0, len })
  }
  for (let changed = true; changed && es.length > 3;) {
    changed = false
    for (let i = 0; i < es.length && es.length > 3; i++) {
      const e = es[i], f = es[(i + 1) % es.length]
      if (e.k !== 'D' && e.k === f.k && Math.abs(e.c - f.c) < 12) {
        es[i] = { a: e.a, b: f.b, k: e.k, c: (e.c * e.len + f.c * f.len) / (e.len + f.len), len: e.len + f.len }
        es.splice((i + 1) % es.length, 1); changed = true
      }
    }
  }
  const line = (e: E) => e.k === 'H' ? { p: { x: 0, y: e.c }, d: { x: 1, y: 0 } } : e.k === 'V' ? { p: { x: e.c, y: 0 }, d: { x: 0, y: 1 } } : { p: e.a, d: { x: (e.b.x - e.a.x) / e.len, y: (e.b.y - e.a.y) / e.len } }
  const out: V2[] = []
  for (let i = 0; i < es.length; i++) {
    const A = line(es[i]), B = line(es[(i + 1) % es.length])
    const cr = A.d.x * B.d.y - A.d.y * B.d.x
    if (Math.abs(cr) < 1e-3) { out.push(es[i].b); continue }
    const t = ((B.p.x - A.p.x) * B.d.y - (B.p.y - A.p.y) * B.d.x) / cr
    out.push({ x: A.p.x + A.d.x * t, y: A.p.y + A.d.y * t })
  }
  // Mini-Kanten weg
  return out.filter((p, i) => dst(p, out[(i + 1) % out.length]) >= 6 || out.length <= 4)
}

const area2 = (p: V2[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q.x * r.y - r.x * q.y } return a / 2 }

interface Seg { room: number; a: V2; u: V2; n: V2; L: number; used: Array<[number, number]> }

/** Laserkarte des Roboters (RoboSim aus buildLiveSim) → OmegaAtelier-Geschoss. */
export function robotFloor(r: RoboSim, name = 'Aus Roboterkarte'): Floor {
  if (!r.live) throw new Error('Keine Roboterkarte')
  const sm = robotSamples(r)
  const phi = Math.abs(sm.phi) < (1.5 * Math.PI) / 180 ? 0 : sm.phi
  const toA = (p: V2) => rot(p, -phi), fromA = (p: V2) => rot(p, phi)

  // Laserpunkte im Raster für „ist hier Wand?“
  const H = new Map<number, number[]>()
  const G = 8, hk = (i: number, j: number) => j * 100003 + i
  const w = r.live.wallPts
  for (let k = 0; k < w.length; k += 2) {
    const p = toA({ x: w[k], y: w[k + 1] }), key = hk(Math.floor(p.x / G), Math.floor(p.y / G))
    let a = H.get(key); if (!a) H.set(key, (a = [])); a.push(p.x, p.y)
  }
  /** Laserkante näher als 7 cm? */
  const laser = (p: V2) => {
    const i0 = Math.floor(p.x / G), j0 = Math.floor(p.y / G)
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = H.get(hk(i0 + di, j0 + dj)); if (!a) continue
      for (let q = 0; q < a.length; q += 2) if ((a[q] - p.x) ** 2 + (a[q + 1] - p.y) ** 2 <= 49) return true
    }
    return false
  }

  /* Räume begradigen */
  const polys = r.rooms.map((rm) => {
    const ring = rm.poly.map(toA)
    let p = ortho(dpRing(ring, 7))
    p = ortho(p)
    if (p.length < 3 || Math.abs(area2(p)) < 2000) p = ring
    return p
  })

  /* Kanten sammeln (Außennormale) */
  const segs: Seg[] = []
  polys.forEach((p, ri) => {
    const s = Math.sign(area2(p)) || 1
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], L = dst(a, b)
      if (L < 10) continue
      const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }
      segs.push({ room: ri, a, u, n: s > 0 ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x }, L, used: [] })
    }
  })

  const walls: Wall[] = []
  let nid = 0
  const id = () => 'rw' + (nid++).toString(36)
  const at = (s: Seg, t: number, off = 0): V2 => ({ x: s.a.x + s.u.x * t + s.n.x * off, y: s.a.y + s.u.y * t + s.n.y * off })
  /** Wand von P nach Q; Lücken im Laser → Tür (innen) bzw. Fenster (außen). */
  const emit = (P: V2, Q: V2, th: number, inner: boolean) => {
    const L = dst(P, Q); if (L < 8) return
    const ux = (Q.x - P.x) / L, uy = (Q.y - P.y) / L
    const step = 5, n = Math.max(1, Math.round(L / step))
    const hit: boolean[] = []
    for (let i = 0; i <= n; i++) { const t = (L * i) / n; hit.push(laser({ x: P.x + ux * t, y: P.y + uy * t })) }
    // Läufe ohne Laser finden
    const gaps: Array<[number, number]> = []
    for (let i = 0; i <= n;) { if (hit[i]) { i++; continue } let j = i; while (j + 1 <= n && !hit[j + 1]) j++; gaps.push([(L * i) / n, (L * j) / n]); i = j + 1 }
    const minGap = inner ? 55 : 70
    const open = gaps.filter(([a, b]) => b - a >= minGap && a > 4 && b < L - 4)
    let t0 = 0
    const piece = (a: number, b: number, extra: Partial<Wall> = {}) => {
      if (b - a < 4) return
      walls.push({ id: id(), a: fromA({ x: P.x + ux * a, y: P.y + uy * a }), b: fromA({ x: P.x + ux * b, y: P.y + uy * b }), thickness: th, ...extra })
    }
    for (const [a, b] of open) {
      piece(t0, a)
      const wdt = b - a
      if (inner && wdt > 170) { /* breiter Durchgang: keine Wand */ }
      else if (inner) piece(a, b, { subtype: 'door', openingWidth: Math.min(wdt - 2, 110) })
      else piece(a, b, { subtype: 'window', openingWidth: wdt - 6, openingHeight: 140, openingSill: 80 })
      t0 = b
    }
    piece(t0, L)
  }

  /* Innenwände: gegenüberliegende, parallele Raumkanten verschiedener Räume */
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const A = segs[i], B = segs[j]
    if (A.room === B.room) continue
    if (Math.abs(A.u.x * B.u.y - A.u.y * B.u.x) > 0.1 || A.n.x * B.n.x + A.n.y * B.n.y > -0.9) continue
    const d = (B.a.x - A.a.x) * A.n.x + (B.a.y - A.a.y) * A.n.y
    if (d < -3 || d > 40) continue
    const tb0 = (B.a.x - A.a.x) * A.u.x + (B.a.y - A.a.y) * A.u.y
    const tb1 = tb0 + B.L * (B.u.x * A.u.x + B.u.y * A.u.y)
    const s0 = Math.max(0, Math.min(tb0, tb1)), s1 = Math.min(A.L, Math.max(tb0, tb1))
    if (s1 - s0 < 15) continue
    A.used.push([s0, s1])
    const pb0 = (at(A, s0).x - B.a.x) * B.u.x + (at(A, s0).y - B.a.y) * B.u.y, pb1 = (at(A, s1).x - B.a.x) * B.u.x + (at(A, s1).y - B.a.y) * B.u.y
    B.used.push([Math.max(0, Math.min(pb0, pb1)), Math.min(B.L, Math.max(pb0, pb1))])
    if (d < 3) continue // Räume stoßen direkt aneinander: offener Übergang
    emit(at(A, s0, d / 2), at(A, s1, d / 2), Math.max(8, Math.min(22, d)), true)
  }

  /* Außenwände: was keine Innenwand ist, nach außen versetzt, Ecken überlappen */
  const TE = 20
  for (const s of segs) {
    const iv = s.used.sort((a, b) => a[0] - b[0])
    let t = 0
    const free: Array<[number, number]> = []
    for (const [a, b] of iv) { if (a > t) free.push([t, a]); t = Math.max(t, b) }
    if (t < s.L) free.push([t, s.L])
    for (const [a, b] of free) {
      if (b - a < 12) continue
      const ea = a < 1 ? -TE / 2 : a, eb = b > s.L - 1 ? b + TE / 2 : b
      emit(at(s, ea, TE / 2), at(s, eb, TE / 2), TE, false)
    }
  }

  const rooms: Room[] = r.rooms.map((rm, i) => ({ id: 'rr' + rm.id, name: rm.name, polygon: polys[i].map(fromA) }))
  let mx = 0, my = 0
  for (const rm of rooms) for (const p of rm.polygon) { mx = Math.max(mx, p.x); my = Math.max(my, p.y) }
  return { id: 'robo-' + (r.live.key.split('|').slice(0, 4).join('-') || 'karte'), name, index: 0, walls, rooms, furniture: [], devices: [], labels: [], layers: { walls: true, furniture: true, devices: true, labels: true }, extent: { width: Math.ceil(mx + 120), height: Math.ceil(my + 120) } }
}
