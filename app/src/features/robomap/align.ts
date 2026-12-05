/**
 * Ausrichtung: Laserkarte des Roboters (cm im Roboter-Raster) → eigener Grundriss (cm im Plan).
 *
 *   plan = t + s · R(θ) · M · robot      (M spiegelt x, wenn mir)
 *
 * Gütemaß: Laserkanten des Roboters sollen auf Wänden/Möbeln des Plans liegen
 * (Distanzfeld, gekappt), seine befahrbare Fläche in Räumen des Plans.
 * Suche: Hauptrichtungen der Wände liefern 8 Drehkandidaten (4 × 90°, gespiegelt
 * oder nicht), je Kandidat grobe Verschiebungssuche auf 16 cm, danach
 * Feinjustierung (Muster-Suche über θ, t, s) auf 4 cm mit bilinearer Abfrage.
 */
import type { RoboSim, V2 } from './model'

export interface AlignT { th: number; s: number; tx: number; ty: number; mir: boolean }
export interface AlignFit extends AlignT { score: number; wallFit: number; freeFit: number; planFit: number }

/* ── Abbildungen ── */
export function xf(T: AlignT, x: number, y: number): V2 {
  const mx = T.mir ? -x : x, c = Math.cos(T.th) * T.s, s = Math.sin(T.th) * T.s
  return { x: T.tx + c * mx - s * y, y: T.ty + s * mx + c * y }
}
export function xfInv(T: AlignT, x: number, y: number): V2 {
  const dx = x - T.tx, dy = y - T.ty, c = Math.cos(T.th) / T.s, s = Math.sin(T.th) / T.s
  const rx = c * dx + s * dy, ry = -s * dx + c * dy
  return { x: T.mir ? -rx : rx, y: ry }
}
export const xfHeading = (T: AlignT, h: number) => (T.mir ? Math.PI - h : h) + T.th
export function xfDir(T: AlignT, v: V2): V2 {
  const mx = T.mir ? -v.x : v.x, c = Math.cos(T.th), s = Math.sin(T.th)
  return { x: c * mx - s * v.y, y: s * mx + c * v.y }
}

/* ── Plan: Distanz zur nächsten Wand-/Möbelkante, „in einem Raum“ ── */
interface Field { ox: number; oy: number; w: number; h: number; cell: number; d: Float32Array; inn: Uint8Array }
export interface PlanField {
  fine: Field; coarse: Field; phi: number; bounds: { x0: number; y0: number; x1: number; y1: number }
  /** Mittellinien der Plan-Wände (ohne Fenster), Punkte alle 10 cm, x,y paarweise */
  ws: Float32Array
}

function chamfer(d: Float32Array, w: number, h: number, c: number) {
  const a = c, b = c * Math.SQRT2
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i; let v = d[k]
    if (i > 0) v = Math.min(v, d[k - 1] + a)
    if (j > 0) { v = Math.min(v, d[k - w] + a); if (i > 0) v = Math.min(v, d[k - w - 1] + b); if (i < w - 1) v = Math.min(v, d[k - w + 1] + b) }
    d[k] = v
  }
  for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
    const k = j * w + i; let v = d[k]
    if (i < w - 1) v = Math.min(v, d[k + 1] + a)
    if (j < h - 1) { v = Math.min(v, d[k + w] + a); if (i < w - 1) v = Math.min(v, d[k + w + 1] + b); if (i > 0) v = Math.min(v, d[k + w - 1] + b) }
    d[k] = v
  }
}

export function planField(p: RoboSim): PlanField {
  const { ox, oy, w, h, cell } = p.grid
  const N = w * h, d = new Float32Array(N).fill(1e6), inn = new Uint8Array(N)
  const mark = (x: number, y: number) => {
    const i = Math.floor((x - ox) / cell), j = Math.floor((y - oy) / cell)
    if (i >= 0 && j >= 0 && i < w && j < h) d[j * w + i] = 0
  }
  // Wandkörper voll: Laserpunkte im (dicker gezeichneten) Wandstück sind kein Fehler
  for (const wp of p.walls) {
    const L = Math.hypot(wp.b.x - wp.a.x, wp.b.y - wp.a.y); if (L < 0.5) continue
    const ux = (wp.b.x - wp.a.x) / L, uy = (wp.b.y - wp.a.y) / L, nx = -uy, ny = ux
    const n0 = Math.ceil((L + wp.extA + wp.extB) / (cell * 0.5)), m0 = Math.max(1, Math.ceil(wp.t / (cell * 0.5)))
    for (let q = 0; q <= n0; q++) for (let r = 0; r <= m0; r++) {
      const a = -wp.extA + ((L + wp.extA + wp.extB) * q) / n0, b = -wp.t / 2 + (wp.t * r) / m0
      mark(wp.a.x + ux * a + nx * b, wp.a.y + uy * a + ny * b)
    }
  }
  for (const sg of p.segs) {
    if (sg.k !== 0 && sg.k !== 1) continue
    const L = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay), n = Math.max(1, Math.ceil(L / (cell * 0.5)))
    for (let q = 0; q <= n; q++) mark(sg.ax + ((sg.bx - sg.ax) * q) / n, sg.ay + ((sg.by - sg.ay) * q) / n)
  }
  chamfer(d, w, h, cell)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let k = 0; k < N; k++) if (p.roomGrid[k] >= 0) {
    inn[k] = 1
    const x = ox + ((k % w) + 0.5) * cell, y = oy + (Math.floor(k / w) + 0.5) * cell
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  // grob ×4 (16 cm): kleinste Distanz, Raum wenn mindestens die Hälfte drin
  const F = 4, cw = Math.ceil(w / F), chh = Math.ceil(h / F)
  const cd = new Float32Array(cw * chh).fill(1e6), cin = new Uint8Array(cw * chh), cnt = new Uint16Array(cw * chh)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, q = Math.floor(j / F) * cw + Math.floor(i / F)
    if (d[k] < cd[q]) cd[q] = d[k]
    cnt[q] += inn[k]
  }
  for (let q = 0; q < cw * chh; q++) cin[q] = cnt[q] >= (F * F) / 2 ? 1 : 0
  // Hauptrichtung der Wände (mod 90°), gewichtet mit der Länge
  let C = 0, S = 0
  for (const wp of p.walls) {
    const L = Math.hypot(wp.b.x - wp.a.x, wp.b.y - wp.a.y), a = Math.atan2(wp.b.y - wp.a.y, wp.b.x - wp.a.x)
    C += Math.cos(4 * a) * L; S += Math.sin(4 * a) * L
  }
  const ws: number[] = []
  for (const wp of p.walls) {
    if (wp.win) continue
    const L = Math.hypot(wp.b.x - wp.a.x, wp.b.y - wp.a.y); if (L < 20) continue
    const n = Math.floor(L / 10)
    for (let q = 1; q < n; q++) ws.push(wp.a.x + ((wp.b.x - wp.a.x) * q) / n, wp.a.y + ((wp.b.y - wp.a.y) * q) / n)
  }
  const wsT = ws.length > 1600 ? ws.filter((_, i) => Math.floor(i / 2) % Math.ceil(ws.length / 1600) === 0) : ws
  return {
    ws: Float32Array.from(wsT),
    fine: { ox, oy, w, h, cell, d, inn },
    coarse: { ox, oy, w: cw, h: chh, cell: cell * F, d: cd, inn: cin },
    phi: Math.atan2(S, C) / 4,
    bounds: { x0, y0, x1, y1 },
  }
}

/* ── Roboter: Laserkanten (gewichtet nach Geradheit) und befahrbare Punkte ── */
export interface RobotSamples {
  wx: Float32Array; wy: Float32Array; ww: Float32Array
  fx: Float32Array; fy: Float32Array
  c: V2; phi: number
  /** alle Laserpunkte (für die Überlagerung beim Ausrichten) */
  all: Float32Array
  /** Raster der Roboterkarte: Raum je Zelle, Abstand zur nächsten Laserkante */
  g: { ox: number; oy: number; w: number; h: number; cell: number; room: Int16Array; clear: Float32Array }
}

export function robotSamples(r: RoboSim): RobotSamples {
  const pts = r.live?.wallPts ?? new Float32Array(0)
  // ausdünnen auf 8 cm
  const keep = new Map<number, number>()
  for (let i = 0; i < pts.length; i += 2) {
    const key = Math.floor(pts[i + 1] / 8) * 100003 + Math.floor(pts[i] / 8)
    if (!keep.has(key)) keep.set(key, i)
  }
  // Nachbarschaft für Geradheit: Hash auf 24 cm
  const H = new Map<number, number[]>()
  const hk = (x: number, y: number) => Math.floor(y / 24) * 100003 + Math.floor(x / 24)
  for (let i = 0; i < pts.length; i += 2) { const k = hk(pts[i], pts[i + 1]); let a = H.get(k); if (!a) H.set(k, (a = [])); a.push(i) }
  const wx: number[] = [], wy: number[] = [], ww: number[] = []
  let C = 0, S = 0
  for (const i of keep.values()) {
    const x = pts[i], y = pts[i + 1]
    let n = 0, mx = 0, my = 0, sxx = 0, syy = 0, sxy = 0
    const gi = Math.floor(x / 24), gj = Math.floor(y / 24)
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = H.get((gj + dj) * 100003 + gi + di); if (!a) continue
      for (const q of a) { const dx = pts[q] - x, dy = pts[q + 1] - y; if (dx * dx + dy * dy > 576) continue; n++; mx += dx; my += dy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy }
    }
    let wgt = 0.3
    if (n >= 4) {
      mx /= n; my /= n
      const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my
      const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det))
      const l1 = tr / 2 + disc, l2 = tr / 2 - disc, an = l1 > 1e-6 ? (l1 - l2) / (l1 + l2) : 0
      wgt = 0.25 + 0.75 * an * an
      const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy)
      C += Math.cos(4 * th) * an * an; S += Math.sin(4 * th) * an * an
    }
    wx.push(x); wy.push(y); ww.push(wgt)
  }
  // befahrbar: Raumzellen mit Abstand zur Wand, Raster 16 cm
  const { ox, oy, w, h, cell } = r.grid
  const fx: number[] = [], fy: number[] = []
  let cx = 0, cy = 0
  for (let j = 0; j < h; j += 4) for (let i = 0; i < w; i += 4) {
    const k = j * w + i
    if (r.roomGrid[k] < 0 || r.clear[k] < 10) continue
    const x = ox + (i + 0.5) * cell, y = oy + (j + 0.5) * cell
    fx.push(x); fy.push(y); cx += x; cy += y
  }
  const thin = <T,>(a: T[], max: number) => (a.length <= max ? a : a.filter((_, i) => i % Math.ceil(a.length / max) === 0))
  const idxW = thin(wx.map((_, i) => i), 1600), idxF = thin(fx.map((_, i) => i), 1400)
  const nf = Math.max(1, fx.length)
  return {
    wx: Float32Array.from(idxW.map((i) => wx[i])), wy: Float32Array.from(idxW.map((i) => wy[i])), ww: Float32Array.from(idxW.map((i) => ww[i])),
    fx: Float32Array.from(idxF.map((i) => fx[i])), fy: Float32Array.from(idxF.map((i) => fy[i])),
    c: { x: cx / nf, y: cy / nf }, phi: Math.atan2(S, C) / 4, all: pts,
    g: { ox, oy, w, h, cell, room: r.roomGrid, clear: r.clear },
  }
}

/* ── Kosten ── */
const TAU = 30, LAMBDA = 0.85

function dAt(f: Field, x: number, y: number) {
  const gx = (x - f.ox) / f.cell - 0.5, gy = (y - f.oy) / f.cell - 0.5
  const i = Math.floor(gx), j = Math.floor(gy)
  if (i < 0 || j < 0 || i >= f.w - 1 || j >= f.h - 1) return 1e3
  const u = gx - i, v = gy - j, k = j * f.w + i
  return (f.d[k] * (1 - u) + f.d[k + 1] * u) * (1 - v) + (f.d[k + f.w] * (1 - u) + f.d[k + f.w + 1] * u) * v
}
function inAt(f: Field, x: number, y: number) {
  const i = Math.floor((x - f.ox) / f.cell), j = Math.floor((y - f.oy) / f.cell)
  return i < 0 || j < 0 || i >= f.w || j >= f.h ? 0 : f.inn[j * f.w + i]
}

/** Gegenrichtung: Plan-Wände, die mitten durch befahrene Fläche des Roboters laufen, passen nicht. */
function planFitOf(ws: Float32Array, sm: RobotSamples, T: AlignT, stride = 1) {
  const G = sm.g, mxs = T.mir ? -1 : 1, c = Math.cos(T.th) / T.s, s = Math.sin(T.th) / T.s
  let good = 0, bad = 0
  for (let i = 0; i < ws.length; i += 2 * stride) {
    const dx = ws[i] - T.tx, dy = ws[i + 1] - T.ty
    const rx = (c * dx + s * dy) * mxs, ry = -s * dx + c * dy
    const gi = Math.floor((rx - G.ox) / G.cell), gj = Math.floor((ry - G.oy) / G.cell)
    if (gi < 0 || gj < 0 || gi >= G.w || gj >= G.h) continue
    const k = gj * G.w + gi
    if (G.room[k] < 0) continue
    if (G.clear[k] > 16) bad++; else good++
  }
  return good + bad < 12 ? 1 : good / (good + bad)
}

function cost(f: Field, sm: RobotSamples, T: AlignT, tau = TAU, ws?: Float32Array) {
  const mxs = T.mir ? -1 : 1, c = Math.cos(T.th) * T.s, s = Math.sin(T.th) * T.s
  let a = 0, wsum = 0
  for (let i = 0; i < sm.wx.length; i++) {
    const x0 = sm.wx[i] * mxs, y0 = sm.wy[i]
    const d = dAt(f, T.tx + c * x0 - s * y0, T.ty + s * x0 + c * y0)
    a += sm.ww[i] * Math.min(d, tau); wsum += sm.ww[i]
  }
  let inside = 0
  for (let i = 0; i < sm.fx.length; i++) {
    const x0 = sm.fx[i] * mxs, y0 = sm.fy[i]
    inside += inAt(f, T.tx + c * x0 - s * y0, T.ty + s * x0 + c * y0)
  }
  const free = sm.fx.length ? inside / sm.fx.length : 1
  const back = ws ? 0.6 * (1 - planFitOf(ws, sm, T, ws.length > 1200 ? 2 : 1)) : 0
  return a / Math.max(1e-6, wsum) / tau + LAMBDA * (1 - free) + 0.6 * (T.s - 1) * (T.s - 1) + back
}

/** Güte zum Anzeigen: Anteil Laserkanten ≤ 10 cm an einer Plankante, Anteil Fläche in Räumen. */
export function fitOf(pf: PlanField, sm: RobotSamples, T: AlignT): AlignFit {
  const f = pf.fine, mxs = T.mir ? -1 : 1, c = Math.cos(T.th) * T.s, s = Math.sin(T.th) * T.s
  let near = 0, wsum = 0
  for (let i = 0; i < sm.wx.length; i++) {
    const x0 = sm.wx[i] * mxs, y0 = sm.wy[i]
    if (dAt(f, T.tx + c * x0 - s * y0, T.ty + s * x0 + c * y0) <= 10) near += sm.ww[i]
    wsum += sm.ww[i]
  }
  let inside = 0
  for (let i = 0; i < sm.fx.length; i++) { const x0 = sm.fx[i] * mxs, y0 = sm.fy[i]; inside += inAt(f, T.tx + c * x0 - s * y0, T.ty + s * x0 + c * y0) }
  const wallFit = wsum ? near / wsum : 0, freeFit = sm.fx.length ? inside / sm.fx.length : 0, planFit = planFitOf(pf.ws, sm, T)
  // Plan-Wände quer durch befahrene Fläche wiegen schwer: schon 30 % davon heißt „falsche Lage“
  const planScore = Math.max(0, 1 - 3 * (1 - planFit))
  const score = (0.45 * wallFit + 0.55 * planScore) * Math.min(1, freeFit / 0.9)
  return { ...T, wallFit, freeFit, planFit, score }
}

/** Feinjustierung ab einer Lage (Muster-Suche). */
export function refine(pf: PlanField, sm: RobotSamples, T0: AlignT, opts: { scale?: boolean; iter?: number; th?: number; t?: number } = {}): AlignT {
  const f = pf.fine
  let T = { ...T0 }, best = cost(f, sm, T, TAU, pf.ws)
  let sth = opts.th ?? (0.8 * Math.PI) / 180, st = opts.t ?? 8, ss = opts.scale === false ? 0 : 0.008
  for (let it = 0; it < (opts.iter ?? 90); it++) {
    let moved = false
    const tryT = (U: AlignT) => { if (U.s < 0.85 || U.s > 1.15) return; const c = cost(f, sm, U, TAU, pf.ws); if (c < best - 1e-7) { best = c; T = U; moved = true } }
    for (const sg of [1, -1]) {
      tryT({ ...T, tx: T.tx + sg * st }); tryT({ ...T, ty: T.ty + sg * st })
      tryT({ ...T, th: T.th + sg * sth })
      if (ss) tryT({ ...T, s: T.s + sg * ss })
    }
    if (!moved) { sth *= 0.5; st *= 0.5; ss *= 0.5; if (st < 0.3 && sth < (0.03 * Math.PI) / 180) break }
  }
  return T
}

/** Einrasten aus einer ungefähren Lage: Umgebung absuchen (±1 m, ±4°), dann fein. */
export function snapNear(pf: PlanField, sm: RobotSamples, T0: AlignT): AlignT {
  const f = pf.fine
  // ausgedünnte Proben für die Umgebungssuche
  const step = Math.max(1, Math.ceil(sm.wx.length / 500)), stepF = Math.max(1, Math.ceil(sm.fx.length / 400))
  const sub: RobotSamples = {
    ...sm,
    wx: sm.wx.filter((_, i) => i % step === 0), wy: sm.wy.filter((_, i) => i % step === 0), ww: sm.ww.filter((_, i) => i % step === 0),
    fx: sm.fx.filter((_, i) => i % stepF === 0), fy: sm.fy.filter((_, i) => i % stepF === 0),
  }
  // um den Schwerpunkt drehen, damit Drehung und Verschiebung getrennt bleiben
  const mx = T0.mir ? -sm.c.x : sm.c.x, c0 = Math.cos(T0.th) * T0.s, s0 = Math.sin(T0.th) * T0.s
  const pv = { x: T0.tx + c0 * mx - s0 * sm.c.y, y: T0.ty + s0 * mx + c0 * sm.c.y }
  let best = T0, bestC = cost(f, sub, T0, 40)
  for (let da = -4; da <= 4; da += 1) {
    const a = (da * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), dx = T0.tx - pv.x, dy = T0.ty - pv.y
    const base = { ...T0, th: T0.th + a, tx: pv.x + c * dx - s * dy, ty: pv.y + s * dx + c * dy }
    for (let oy = -100; oy <= 100; oy += 10) for (let ox = -100; ox <= 100; ox += 10) {
      const U = { ...base, tx: base.tx + ox, ty: base.ty + oy }
      const cc = cost(f, sub, U, 40)
      if (cc < bestC) { bestC = cc; best = U }
    }
  }
  return refine(pf, sm, refine(pf, sm, best, { scale: false, iter: 60, t: 6 }), { iter: 60, t: 2, th: (0.3 * Math.PI) / 180 })
}

/** Vollautomatisch: Kandidaten aus den Wandrichtungen, grobe Verschiebung, Feinjustierung. */
export function autoAlign(pf: PlanField, sm: RobotSamples): AlignFit {
  const cf = pf.coarse
  // grobe Stichprobe
  const pick = (n: number, max: number) => { const step = Math.max(1, Math.ceil(n / max)); const a: number[] = []; for (let i = 0; i < n; i += step) a.push(i); return a }
  const iw = pick(sm.wx.length, 420), iF = pick(sm.fx.length, 320)
  const seeds: Array<{ T: AlignT; c: number }> = []
  for (const mir of [false, true]) {
    const phiR = mir ? -sm.phi : sm.phi
    for (let k = 0; k < 4; k++) {
      const th = pf.phi - phiR + (k * Math.PI) / 2
      const co = Math.cos(th), si = Math.sin(th), mxs = mir ? -1 : 1
      // Proben relativ zum Schwerpunkt drehen
      const qwx = iw.map((i) => { const x = (sm.wx[i] - sm.c.x) * mxs, y = sm.wy[i] - sm.c.y; return co * x - si * y })
      const qwy = iw.map((i) => { const x = (sm.wx[i] - sm.c.x) * mxs, y = sm.wy[i] - sm.c.y; return si * x + co * y })
      const qfx = iF.map((i) => { const x = (sm.fx[i] - sm.c.x) * mxs, y = sm.fy[i] - sm.c.y; return co * x - si * y })
      const qfy = iF.map((i) => { const x = (sm.fx[i] - sm.c.x) * mxs, y = sm.fy[i] - sm.c.y; return si * x + co * y })
      const wsum = iw.reduce((a, i) => a + sm.ww[i], 0) || 1
      const local: Array<{ px: number; py: number; c: number }> = []
      // Schwerpunkt des Roboters auf jede grobe Zelle im Plan (in einem Raum oder direkt daneben)
      for (let j = 0; j < cf.h; j++) for (let i = 0; i < cf.w; i++) {
        let ok = false
        for (let dj = -1; dj <= 1 && !ok; dj++) for (let di = -1; di <= 1 && !ok; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < cf.w && jj < cf.h && cf.inn[jj * cf.w + ii]) ok = true }
        if (!ok) continue
        const px = cf.ox + (i + 0.5) * cf.cell, py = cf.oy + (j + 0.5) * cf.cell
        let a = 0
        for (let q = 0; q < iw.length; q++) a += sm.ww[iw[q]] * Math.min(dAt(cf, px + qwx[q], py + qwy[q]), 48)
        let inside = 0
        for (let q = 0; q < iF.length; q++) inside += inAt(cf, px + qfx[q], py + qfy[q])
        const c = a / wsum / 48 + LAMBDA * (1 - (iF.length ? inside / iF.length : 1))
        local.push({ px, py, c })
      }
      local.sort((a, b) => a.c - b.c)
      for (const l of local.slice(0, 3)) {
        // t so, dass der Roboter-Schwerpunkt auf (px, py) liegt
        const cx = sm.c.x * mxs, cy = sm.c.y
        seeds.push({ T: { th, s: 1, mir, tx: l.px - (co * cx - si * cy), ty: l.py - (si * cx + co * cy) }, c: l.c + (mir ? 0.02 : 0) })
      }
    }
  }
  seeds.sort((a, b) => a.c - b.c)
  let best: AlignT | null = null, bestC = Infinity
  for (const s of seeds.slice(0, 10)) {
    const T = refine(pf, sm, s.T, { scale: false, iter: 60, t: 10 })
    const T2 = refine(pf, sm, T, { iter: 60, t: 2, th: (0.3 * Math.PI) / 180 })
    const c = cost(pf.fine, sm, T2, TAU, pf.ws) + (T2.mir ? 0.02 : 0)
    if (c < bestC) { bestC = c; best = T2 }
  }
  const T = best ?? { th: 0, s: 1, tx: 0, ty: 0, mir: false }
  return fitOf(pf, sm, T)
}

/* ── Merken je Plan + Roboterkarte ── */
const KEY = 'omega.robomap.align'
export function planKey(p: { id?: string; walls: Array<{ a: V2; b: V2 }> }) {
  let h = 2166136261
  for (const w of p.walls) for (const v of [w.a.x, w.a.y, w.b.x, w.b.y]) { h ^= Math.round(v); h = Math.imul(h, 16777619) }
  return `${p.id ?? 'plan'}:${p.walls.length}:${(h >>> 0).toString(36)}`
}
export function loadAlign(key: string): (AlignT & { manual?: boolean }) | null {
  try { const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, AlignT & { manual?: boolean }>; return all[key] ?? null } catch { return null }
}
export function saveAlign(key: string, T: AlignT & { manual?: boolean } | null) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, AlignT>
    if (T) all[key] = { th: T.th, s: T.s, tx: T.tx, ty: T.ty, mir: T.mir, ...(T as { manual?: boolean }).manual ? { manual: true } : {} } as AlignT
    else delete all[key]
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* privat */ }
}
