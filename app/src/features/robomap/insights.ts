/**
 * insights.ts — KI-Auswertung für Staubi auf Basis von Grundriss + echter Laserkarte (Claude, Runde 15).
 *
 * Rein rechnend, ohne Renderer und ohne Cloud-Dienst. Grundlage ist `scanTwin`
 * (Karte im Grundriss ausgerichtet). Daraus entstehen:
 *  · KI-Raumerkennung   — Raum1…Raum7 der Roboterkarte bekommen die echten Raumnamen
 *  · Abdeckung          — welcher Anteil je Raum bei der letzten Fahrt überstrichen wurde
 *  · Dringlichkeit      — welche Räume heute dran sind und warum
 *  · Route              — kürzeste Raumfolge ab Station mit Zeitprognose
 *  · Engstellen-Radar   — Durchgänge, in denen Staubi (35 cm) knapp passt oder hängen bleibt
 */
import { catOf } from './ai'
import { mapFurnitureItem, planDock, ROBOT_R, type RoboFloor, type V2 } from './model'
import type { ScanTwin } from './scanTwin'

export interface MapRoomName { id: number; original: string; name: string; confidence: number }
export interface RoomInsight { idx: number; id: string; name: string; area: number; covered: number | null; missed: number | null; priority: number; reasons: string[] }
export interface Pinch { c: V2; width: number; room: string; near: string | null; blocked: boolean }
export interface RouteStep { idx: number; id: string; name: string; area: number; minutes: number; c: V2 }
export interface RobotInsights {
  names: MapRoomName[]
  rooms: RoomInsight[]
  pinches: Pinch[]
  route: RouteStep[]
  minutes: number
  travel: number
  days: number | null
  trusted: boolean
  coverage: number | null
  summary: string[]
  prompt: string
}

const CAT_WEIGHT: Record<string, number> = { kueche: 1, flur: 0.95, ess: 0.85, wohn: 0.75, bad: 0.7, kind: 0.7, buero: 0.6, schlaf: 0.55, gast: 0.5, abstell: 0.35, other: 0.5 }
const CAT_WHY: Record<string, string> = {
  kueche: 'Küche: Krümel und Spritzer sammeln sich am schnellsten',
  flur: 'Eingang: Straßenschmutz und Sand von den Schuhen',
  ess: 'Essplatz: Krümel unter Tisch und Stühlen',
  wohn: 'Wohnraum: Staub und Fasern rund um Sofa und Teppich',
  bad: 'Bad: Haare und Feuchtigkeit',
  schlaf: 'Schlafzimmer: vor allem feiner Staub',
}

function pointIn(x: number, y: number, ring: V2[]) {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}

/** Raum1…n der Roboterkarte → Raumnamen des Grundrisses (Flächenanteil im Raster). */
export function recognizeRooms(twin: ScanTwin, floor: RoboFloor): MapRoomName[] {
  const g = twin.grid
  const raw = twin.rooms.map((r) => {
    const outer = r.rings[0], holes = r.rings.slice(1)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const p of outer) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
    const i0 = Math.max(0, Math.floor((x0 - g.ox) / g.cell)), i1 = Math.min(g.w - 1, Math.ceil((x1 - g.ox) / g.cell))
    const j0 = Math.max(0, Math.floor((y0 - g.oy) / g.cell)), j1 = Math.min(g.h - 1, Math.ceil((y1 - g.oy) / g.cell))
    const tally = new Map<number, number>()
    let total = 0
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = g.ox + (i + 0.5) * g.cell, y = g.oy + (j + 0.5) * g.cell
      if (!pointIn(x, y, outer) || holes.some((h) => pointIn(x, y, h))) continue
      total++
      const ri = g.room[j * g.w + i]
      if (ri >= 0) tally.set(ri, (tally.get(ri) ?? 0) + 1)
    }
    let best = -1, count = 0
    for (const [ri, n] of tally) if (n > count) { best = ri; count = n }
    const confidence = total ? count / total : 0
    return { id: r.id, original: r.name, best, confidence, area: r.area }
  })
  const used = new Map<string, number>()
  return raw.sort((a, b) => b.area - a.area).map((r) => {
    const base = twin.quality.trusted && r.best >= 0 && r.confidence >= 0.45 ? floor.rooms[r.best]?.name ?? r.original : r.original
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    return { id: r.id, original: r.original, name: n > 1 ? `${base} · Teil ${n}` : base, confidence: base === r.original ? 0 : r.confidence }
  }).sort((a, b) => a.id - b.id)
}

/** Mittelpunkt eines Raums aus seinen freien Rasterzellen (auch für L-förmige Räume innen). */
function roomCenter(twin: ScanTwin, idx: number, poly: V2[]): V2 {
  const g = twin.grid
  let sx = 0, sy = 0, n = 0
  for (let k = 0; k < g.room.length; k++) if (g.room[k] === idx && g.free[k]) {
    sx += g.ox + ((k % g.w) + 0.5) * g.cell; sy += g.oy + (Math.floor(k / g.w) + 0.5) * g.cell; n++
  }
  if (n) return { x: sx / n, y: sy / n }
  return poly.reduce((v, p) => ({ x: v.x + p.x / poly.length, y: v.y + p.y / poly.length }), { x: 0, y: 0 })
}
function polyArea(p: V2[]) {
  let a = 0
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y }
  return Math.abs(a / 2) / 1e4
}

/** Engstellen: Mittelachse des freien Raums, an der die lichte Breite unter ~41 cm fällt. */
function pinchPoints(twin: ScanTwin, floor: RoboFloor): Pinch[] {
  const g = twin.grid, W = g.w, H = g.h, N = W * H, C = g.cell
  const block = new Uint8Array(N)
  for (let k = 0; k < N; k++) if (!g.free[k]) block[k] = 1
  // Wände (ohne Türen) als Hindernis eintragen — Räume grenzen im Raster sonst nahtlos aneinander
  for (const w of floor.walls) {
    if (w.subtype === 'door') continue
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), n = Math.max(1, Math.ceil(L / (C * 0.5)))
    const half = Math.max(C / 2, (w.thickness ?? 10) / 2)
    const ux = L ? (w.b.x - w.a.x) / L : 0, uy = L ? (w.b.y - w.a.y) / L : 0
    for (let q = 0; q <= n; q++) for (let s = -half; s <= half; s += C / 2) {
      const x = w.a.x + ((w.b.x - w.a.x) * q) / n - uy * s, y = w.a.y + ((w.b.y - w.a.y) * q) / n + ux * s
      const i = Math.floor((x - g.ox) / C), j = Math.floor((y - g.oy) / C)
      if (i >= 0 && j >= 0 && i < W && j < H) block[j * W + i] = 1
    }
  }
  const d = new Float32Array(N)
  for (let k = 0; k < N; k++) d[k] = block[k] ? 0 : 1e6
  const a = C, b = C * Math.SQRT2
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i; let v = d[k]
    if (i > 0) v = Math.min(v, d[k - 1] + a)
    if (j > 0) { v = Math.min(v, d[k - W] + a); if (i > 0) v = Math.min(v, d[k - W - 1] + b); if (i < W - 1) v = Math.min(v, d[k - W + 1] + b) }
    d[k] = v
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = j * W + i; let v = d[k]
    if (i < W - 1) v = Math.min(v, d[k + 1] + a)
    if (j < H - 1) { v = Math.min(v, d[k + W] + a); if (i < W - 1) v = Math.min(v, d[k + W + 1] + b); if (i > 0) v = Math.min(v, d[k + W - 1] + b) }
    d[k] = v
  }
  const limit = ROBOT_R + 3.5
  const mark = new Uint8Array(N)
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i, v = d[k]
    if (block[k] || g.room[k] < 0 || v > limit || v < 6) continue
    const ridgeX = v >= d[k - 1] && v >= d[k + 1] && (d[k - 1] < v || d[k + 1] < v)
    const ridgeY = v >= d[k - W] && v >= d[k + W] && (d[k - W] < v || d[k + W] < v)
    // Engstelle nur, wenn quer zur Achse beidseitig Hindernisse nah sind (kein Wandrand allein)
    if ((ridgeX && d[k - W] >= v - 0.1 && d[k + W] >= v - 0.1) || (ridgeY && d[k - 1] >= v - 0.1 && d[k + 1] >= v - 0.1)) mark[k] = 1
  }
  const seen = new Uint8Array(N), out: Pinch[] = []
  const items = floor.furniture.filter((f) => !(f as { hidden?: boolean }).hidden).map((f) => ({ f, it: mapFurnitureItem(f) })).filter((x) => x.it && x.it.kind !== 'carpet')
  for (let k0 = 0; k0 < N; k0++) {
    if (!mark[k0] || seen[k0]) continue
    const stack = [k0], cells: number[] = []
    seen[k0] = 1
    while (stack.length) {
      const k = stack.pop()!; cells.push(k)
      const i = k % W, j = Math.floor(k / W)
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj
        if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue
        const q = jj * W + ii
        if (mark[q] && !seen[q]) { seen[q] = 1; stack.push(q) }
      }
    }
    if (cells.length < 3) continue
    let sx = 0, sy = 0, dmin = Infinity
    for (const k of cells) { sx += g.ox + ((k % W) + 0.5) * C; sy += g.oy + (Math.floor(k / W) + 0.5) * C; dmin = Math.min(dmin, d[k]) }
    const c = { x: sx / cells.length, y: sy / cells.length }
    const width = Math.round(2 * dmin)
    const ci = Math.floor((c.x - g.ox) / C), cj = Math.floor((c.y - g.oy) / C)
    const ri = ci >= 0 && cj >= 0 && ci < W && cj < H && g.room[cj * W + ci] >= 0 ? g.room[cj * W + ci] : g.room[cells[0]]
    let near: string | null = null, nd = 90
    for (const { f, it } of items) {
      const dist = Math.hypot(it!.c.x - c.x, it!.c.y - c.y) - Math.max(it!.w, it!.d) / 2
      if (dist < nd) { nd = dist; near = (f as { label?: string }).label ?? it!.name }
    }
    out.push({ c, width, room: floor.rooms[ri]?.name ?? '', near, blocked: width < ROBOT_R * 2 })
  }
  return out.sort((p, q) => p.width - q.width).slice(0, 6)
}

/** Kürzeste offene Rundfahrt ab Station: nächster Nachbar, danach 2-opt. */
function shortestOrder(start: V2, pts: V2[]) {
  const n = pts.length
  const order: number[] = [], used = new Array(n).fill(false)
  let cur = start
  for (let s = 0; s < n; s++) {
    let best = -1, bd = Infinity
    for (let i = 0; i < n; i++) if (!used[i]) { const dd = Math.hypot(pts[i].x - cur.x, pts[i].y - cur.y); if (dd < bd) { bd = dd; best = i } }
    used[best] = true; order.push(best); cur = pts[best]
  }
  const at = (k: number) => (k < 0 ? start : pts[order[k]])
  const len = () => { let L = 0; for (let k = 0; k < n; k++) L += Math.hypot(at(k).x - at(k - 1).x, at(k).y - at(k - 1).y); return L }
  let improved = true, guard = 0
  while (improved && guard++ < 50) {
    improved = false
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
      const before = len()
      order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse())
      if (len() < before - 0.5) improved = true
      else order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse())
    }
  }
  return { order, length: len() }
}

export function robotInsights(twin: ScanTwin, floor: RoboFloor, now = Date.now()): RobotInsights {
  const names = recognizeRooms(twin, floor)
  const days = twin.routeAt ? Math.max(0, (now / 1000 - twin.routeAt) / 86400) : null
  const rooms: RoomInsight[] = []
  floor.rooms.forEach((r, idx) => {
    if (r.zoneType === 'outdoor' || r.polygon.length < 3) return
    const area = polyArea(r.polygon)
    const cov = twin.coverage.find((c) => c.id === idx)
    const covered = cov ? cov.covered : null
    const missed = cov ? cov.area * (1 - cov.covered) : null
    const cat = catOf(r.name)
    const reasons: string[] = []
    let p = CAT_WEIGHT[cat] ?? 0.5
    if (CAT_WHY[cat]) reasons.push(CAT_WHY[cat])
    if (covered !== null) {
      p += (1 - covered) * 0.9
      if (covered < 0.6) reasons.push(`Letzte Fahrt hat nur ${Math.round(covered * 100)} % erreicht`)
      else reasons.push(`Letzte Fahrt: ${Math.round(covered * 100)} % überstrichen`)
    }
    if (days !== null) { p += Math.min(days / 4, 1) * 0.45; if (days >= 2) reasons.push(`Seit ${Math.floor(days)} Tagen nicht gereinigt`) }
    rooms.push({ idx, id: r.id, name: r.name, area, covered, missed, priority: Math.round(Math.min(p / 2.3, 1) * 100), reasons })
  })
  rooms.sort((a, b) => b.priority - a.priority)

  const dock = floor.robo?.dock ? planDock(floor.robo.dock).robot : twin.charger
  const targets = floor.rooms.map((r, idx) => ({ r, idx })).filter(({ r }) => r.zoneType !== 'outdoor' && r.polygon.length >= 3 && polyArea(r.polygon) >= 0.8)
  const centers = targets.map(({ r, idx }) => roomCenter(twin, idx, r.polygon))
  const { order, length } = shortestOrder(dock ?? centers[0] ?? { x: 0, y: 0 }, centers)
  const route: RouteStep[] = order.map((k) => {
    const { r, idx } = targets[k], area = polyArea(r.polygon)
    const wet = /bad|k(ü|ue)che/i.test(r.name)
    return { idx, id: r.id, name: r.name, area, minutes: Math.max(1, Math.round(area * (wet ? 1.2 : 0.95))), c: centers[k] }
  })
  const travel = length / 100
  const minutes = Math.round(route.reduce((s, r) => s + r.minutes, 0) + travel / 0.25 / 60 + route.length * 0.4)

  const pinches = twin.quality.trusted ? pinchPoints(twin, floor) : []
  let covered = 0, total = 0
  for (const c of twin.coverage) { total += c.area; covered += c.area * c.covered }
  const coverage = total ? covered / total : null

  const summary: string[] = []
  if (!twin.quality.trusted) summary.push('Karte und Grundriss passen noch nicht sicher übereinander. Die Raumerkennung bleibt deshalb vorsichtig.')
  const named = names.filter((n) => n.confidence > 0)
  if (named.length) summary.push(`${named.length} von ${names.length} Roboterräumen erkannt`)
  if (coverage !== null) summary.push(`Letzte Fahrt: ${Math.round(coverage * 100)} % der Wohnfläche überstrichen`)
  if (pinches.some((p) => p.blocked)) summary.push(`${pinches.filter((p) => p.blocked).length} Spalten, in die Staubi nicht hineinkommt`)
  if (twin.issues.length) summary.push(`${twin.issues.length} Stellen, an denen der Grundriss nicht zum Laserscan passt`)
  const top = rooms.filter((r) => r.priority >= 55).slice(0, 3)
  const prompt = top.length ? `Heute zuerst ${top.map((r) => r.name).join(', ')} gründlich, danach der Rest normal` : 'Alles normal reinigen'
  return { names, rooms, pinches, route, minutes, travel, days, trusted: twin.quality.trusted, coverage, summary, prompt }
}
