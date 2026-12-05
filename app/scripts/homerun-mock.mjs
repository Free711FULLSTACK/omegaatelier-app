#!/usr/bin/env node
/**
 * Attrappe von „HomeRun Local“ (API wie docs/API_CONTRACT.md + backend/server.py),
 * damit sich die Live-Karte ohne Roboter ausprobieren lässt.
 *
 *   node scripts/homerun-mock.mjs [port=8787]
 *
 * Liefert eine Wohnung im Roboter-Raster (5 cm/px) mit Laserwänden, Möbelinseln,
 * Station, Sperrzone und einer Route; Zustand als Server-Sent Events; Befehle
 * verändern den Zustand (Start → Reinigung → Rückkehr → Laden, danach neue Route).
 */
import http from 'node:http'

const PORT = Number(process.argv[2] || process.env.PORT || 8787)
const RES = 5 // cm je Pixel
const MARGIN = 16

/* ── Wohnung in cm ── */
const ROOMS = [
  { id: 1, name: 'Wohnzimmer', r: [0, 0, 520, 430] },
  { id: 2, name: 'Küche', r: [520, 0, 820, 300] },
  { id: 3, name: 'Flur', r: [520, 300, 820, 430] },
  { id: 4, name: 'Schlafzimmer', r: [0, 430, 400, 800] },
  { id: 5, name: 'Bad', r: [400, 430, 620, 640] },
  { id: 6, name: 'Room6', r: [620, 430, 820, 800] },
  { id: 7, name: 'Abstellraum', r: [400, 640, 620, 800] },
]
const DOORS = [[470, 300, 570, 330], [460, 400, 560, 470], [560, 410, 660, 460], [300, 400, 380, 470], [660, 400, 760, 470], [580, 600, 660, 690], [440, 610, 520, 680]]
const ISLANDS = [[150, 200, 330, 290], [620, 120, 720, 180], [120, 560, 300, 760]] // Sofa, Kücheninsel, Bett (Rahmen)
const NOGO = [[700, 20, 800, 90]]

const Wpx = Math.ceil(820 / RES) + MARGIN * 2, Hpx = Math.ceil(800 / RES) + MARGIN * 2
const P = (cm) => Math.round(cm / RES) + MARGIN
const grid = new Int16Array(Wpx * Hpx).fill(0) // 0 außen, -1 Wand, >0 Raum
for (const room of ROOMS) { const [x0, y0, x1, y1] = room.r.map(P); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grid[y * Wpx + x] = room.id }
const inRect = (x, y, rs) => rs.some(([a, b, c, d]) => x >= P(a) && x < P(c) && y >= P(b) && y < P(d))
const wall = new Uint8Array(Wpx * Hpx)
for (let y = 0; y < Hpx; y++) for (let x = 0; x < Wpx; x++) {
  const v = grid[y * Wpx + x]; if (v <= 0) continue
  const nb = [grid[y * Wpx + x - 1], grid[y * Wpx + x + 1], grid[(y - 1) * Wpx + x], grid[(y + 1) * Wpx + x]]
  if (nb.some((n) => n !== v) && !(inRect(x, y, DOORS) && nb.every((n) => n > 0))) wall[y * Wpx + x] = 1
}
for (const [a, b, c, d] of ISLANDS) {
  const x0 = P(a), y0 = P(b), x1 = P(c), y1 = P(d)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (x === x0 || y === y0 || x === x1 - 1 || y === y1 - 1 || (x - x0) % 9 === 0) wall[y * Wpx + x] = 1
}
const cellRoom = new Int16Array(Wpx * Hpx)
for (let k = 0; k < cellRoom.length; k++) cellRoom[k] = wall[k] ? -1 : grid[k]
// Inseln: Innenflächen gehören nicht zum Raum
for (const [a, b, c, d] of ISLANDS) for (let y = P(b); y < P(d); y++) for (let x = P(a); x < P(c); x++) cellRoom[y * Wpx + x] = -1

function rings(id) {
  const out = new Map() // "x,y" -> [[nx,ny], ...]
  const add = (ax, ay, bx, by) => { const k = ax + ',' + ay; if (!out.has(k)) out.set(k, []); out.get(k).push([bx, by]) }
  const at = (x, y) => (x < 0 || y < 0 || x >= Wpx || y >= Hpx ? -2 : cellRoom[y * Wpx + x])
  for (let y = 0; y < Hpx; y++) for (let x = 0; x < Wpx; x++) {
    if (at(x, y) !== id) continue
    if (at(x, y - 1) !== id) add(x, y, x + 1, y)
    if (at(x + 1, y) !== id) add(x + 1, y, x + 1, y + 1)
    if (at(x, y + 1) !== id) add(x + 1, y + 1, x, y + 1)
    if (at(x - 1, y) !== id) add(x, y + 1, x, y)
  }
  const res = []
  for (;;) {
    const start = [...out.entries()].find(([, v]) => v.length)
    if (!start) break
    const [sx, sy] = start[0].split(',').map(Number)
    const ring = [[sx, sy]]
    let cx = sx, cy = sy
    for (let guard = 0; guard < 200000; guard++) {
      const list = out.get(cx + ',' + cy); if (!list || !list.length) break
      const [nx, ny] = list.shift()
      if (nx === sx && ny === sy) break
      ring.push([nx, ny]); cx = nx; cy = ny
    }
    const simp = ring.filter((c, i) => { const p = ring[(i - 1 + ring.length) % ring.length], q = ring[(i + 1) % ring.length]; return (c[0] - p[0]) * (q[1] - c[1]) !== (c[1] - p[1]) * (q[0] - c[0]) })
    if (simp.length >= 3) res.push(simp)
  }
  return res.sort((a, b) => b.length - a.length)
}

const roomInfo = ROOMS.map((r) => {
  let n = 0, sx = 0, sy = 0
  for (let k = 0; k < cellRoom.length; k++) if (cellRoom[k] === r.id) { n++; sx += k % Wpx; sy += Math.floor(k / Wpx) }
  return {
    id: r.id, name: r.name, split: false, split_of: null, pixels: n, area_m2: Math.round(n * (RES / 100) ** 2 * 100) / 100,
    centroid: [Math.round((sx / n) * 10) / 10, Math.round((sy / n) * 10) / 10], rings: rings(r.id),
    settings: { sweep_count: 1, mop_count: 1, fan: r.id === 2 ? 'strong' : 'normal', water: r.id === 5 ? 'high' : 'middle', sweep_forbidden: false, mop_forbidden: false, y_mode: null, order: null },
  }
})
const wallCells = []
for (let k = 0; k < wall.length; k++) if (wall[k]) wallCells.push([k % Wpx, Math.floor(k / Wpx)])
const CHARGER = [P(800) - 4, P(365)] // Flur, an der Ostwand
const ORIGIN = [4000, 4100]
const nogoPx = NOGO.map(([a, b, c, d]) => [[P(a), P(b)], [P(c), P(b)], [P(c), P(d)], [P(a), P(d)]])
const cmdOf = ([px, py]) => [Math.round(px * 10 - ORIGIN[0]), Math.round(ORIGIN[1] - py * 10)]

/* ── Route: je Raum Bahnen, über Türen verbunden ── */
const freeAt = (x, y, id, c = 3) => { for (let dy = -c; dy <= c; dy++) for (let dx = -c; dx <= c; dx++) { const xx = Math.round(x + dx), yy = Math.round(y + dy); if (xx < 0 || yy < 0 || xx >= Wpx || yy >= Hpx || cellRoom[yy * Wpx + xx] !== id) return false } return true }
const doorC = DOORS.map(([a, b, c, d]) => [(P(a) + P(c)) / 2, (P(b) + P(d)) / 2])
function routeFor(ids) {
  const pts = [[CHARGER[0], CHARGER[1]], [CHARGER[0] - 10, CHARGER[1]]]
  const goVia = (to) => {
    const from = pts[pts.length - 1]
    const d = doorC.slice().sort((p, q) => Math.hypot(p[0] - from[0], p[1] - from[1]) + Math.hypot(p[0] - to[0], p[1] - to[1]) - Math.hypot(q[0] - from[0], q[1] - from[1]) - Math.hypot(q[0] - to[0], q[1] - to[1]))[0]
    pts.push(d, to)
  }
  for (const id of ids) {
    const r = ROOMS.find((q) => q.id === id); if (!r) continue
    const [x0, y0, x1, y1] = r.r.map(P)
    // Rand zuerst (wie echte Laser-Roboter), dann Bahnen
    const e = 4.5, loop = [[x0 + e, y0 + e], [x1 - e, y0 + e], [x1 - e, y1 - e], [x0 + e, y1 - e], [x0 + e, y0 + e]]
    goVia(loop[0]); pts.push(...loop.slice(1))
    let first = false, dir = 1
    for (let y = y0 + 5; y < y1 - 4; y += 4.4) {
      const xs = []
      for (let x = x0 + 4; x < x1 - 4; x += 1) if (freeAt(x, y, id)) xs.push(x)
      if (xs.length < 4) continue
      // zusammenhängende Läufe
      const runs = []; let s = xs[0], prev = xs[0]
      for (const x of xs.slice(1)) { if (x !== prev + 1) { runs.push([s, prev]); s = x } prev = x }
      runs.push([s, prev])
      const ordered = dir > 0 ? runs : runs.slice().reverse()
      for (const [a, b] of ordered) {
        const A = dir > 0 ? [a, y] : [b, y], B = dir > 0 ? [b, y] : [a, y]
        if (first) { goVia(A); first = false } else pts.push(A)
        pts.push(B)
      }
      dir = -dir
    }
  }
  goVia([CHARGER[0] - 14, CHARGER[1]])
  pts.push([CHARGER[0], CHARGER[1]])
  return pts.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])
}

/* ── Zustand ── */
let route = routeFor([3, 2, 1, 4, 5, 6, 7]), routeAt = Math.floor(Date.now() / 1000) - 3600 * 5
let plan = null
const st = { source: 'robot', connected: true, state: 'charging', battery: 76, fan: 'normal', water: 'middle', mode: 'smart', clean_area: 0, clean_time: 0, fault: 0, raw: {}, last_update: Date.now() / 1000 }
const subs = new Set()
const push = () => { st.last_update = Date.now() / 1000; const msg = `data: ${JSON.stringify(st)}\n\n`; for (const r of subs) r.write(msg) }
let phaseT = 0
setInterval(() => {
  phaseT++
  if (st.state === 'cleaning') {
    st.clean_area = Math.round((st.clean_area + 0.6) * 10) / 10
    if (phaseT % 5 === 0) st.clean_time++
    if (phaseT % 6 === 0) st.battery = Math.max(8, st.battery - 1)
    if (phaseT > 40) { st.state = 'returning'; phaseT = 0 }
  } else if (st.state === 'returning') {
    if (phaseT > 6) { st.state = 'charging'; phaseT = 0; route = routeFor(plan ?? [1, 2, 3, 4, 5, 6, 7]); routeAt = Math.floor(Date.now() / 1000); plan = null; console.log('[mock] Fahrt beendet → neue Route', route.length, 'Punkte') }
  } else if (st.state === 'charging') {
    if (phaseT % 2 === 0) st.battery = Math.min(100, st.battery + 1)
    if (st.battery >= 100) st.state = 'docked'
  }
  push()
}, 1000)

const consumables = [
  { name: 'Hauptbürste', remaining_min: 14820, full_min: 18000, percent: 82.3, hours_left: 247 },
  { name: 'Seitenbürste', remaining_min: 5400, full_min: 12000, percent: 45, hours_left: 90 },
  { name: 'Filter', remaining_min: 960, full_min: 9000, percent: 10.7, hours_left: 16 },
  { name: 'Mopp', remaining_min: 7200, full_min: 10800, percent: 66.7, hours_left: 120 },
  { name: 'Sensoren', remaining_min: 1500, full_min: 1800, percent: 83.3, hours_left: 25 },
]

/* ── HTTP ── */
const cors = (req) => {
  const o = req.headers.origin
  return o ? { 'Access-Control-Allow-Origin': o, Vary: 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-HomeRun-Token', 'Access-Control-Allow-Private-Network': 'true' } : {}
}
const json = (req, res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(req) }); res.end(JSON.stringify(body)) }
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}) } catch { ok({}) } }) })

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = url.pathname
  if (req.method === 'OPTIONS') { res.writeHead(204, cors(req)); return res.end() }
  if (p !== '/api/events') console.log('[mock]', req.method, p)
  if (p === '/api/state') return json(req, res, 200, st)
  if (p === '/api/capabilities') return json(req, res, 200, { model: 'XU7100', name: 'Philips HomeRun 7000 · Attrappe', schema: 'mock', fan_levels: ['quiet', 'normal', 'strong', 'max'], water_levels: ['closed', 'low', 'middle', 'high'], modes: ['smart', 'zone', 'pose', 'part'], features: [] })
  if (p === '/api/diagnostics') return json(req, res, 200, { consumables, faults: [], totals: { area: 4120, time: 9300, runs: 212 } })
  if (p === '/api/floors') return json(req, res, 200, { ok: true, floors: [{ id: 1, name: 'EG', time: routeAt }], selected: 1, active: 1 })
  if (p === '/api/floors/select') return json(req, res, 200, { ok: true })
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no', ...cors(req) })
    res.write(`data: ${JSON.stringify(st)}\n\n`)
    subs.add(res); const ka = setInterval(() => res.write(': keepalive\n\n'), 15000)
    req.on('close', () => { subs.delete(res); clearInterval(ka) })
    return
  }
  if (p === '/api/map/vector') return json(req, res, 200, {
    ok: true, width: Wpx, height: Hpx, resolution_cm: RES, size_m: [Wpx * RES / 100, Hpx * RES / 100], origin: ORIGIN, map_id: 7, rooms: roomInfo, walls: wallCells,
    charger_px: CHARGER, charger_raw: CHARGER.map((v) => v * 10), floor: 'EG', floor_id: 1, path: route, robot_px: route[route.length - 1],
    route_info: { points: route.length, at: routeAt, live: false }, active: true,
    no_go_zones: nogoPx.map((px) => ({ mode: 0, cmd: px.map(cmdOf), px })), virtual_walls: [], stuck: [], suggested_zones: [],
  })
  if (p === '/api/map/meta') return json(req, res, 200, { ok: true, width: Wpx, height: Hpx, resolution_mm: RES * 10, origin: ORIGIN, charger: CHARGER, robot: CHARGER, rooms: roomInfo.map((r) => ({ id: r.id, name: r.name })), path_points: route.length, ts: routeAt })
  if (req.method !== 'POST') return json(req, res, 404, { ok: false, error: 'not found' })
  const b = await body(req)
  if (p === '/api/command') {
    const a = b.action
    if (a === 'start') { if (st.state !== 'paused') { st.clean_area = 0; st.clean_time = 0; phaseT = 0 } st.state = 'cleaning' }
    else if (a === 'pause') st.state = 'paused'
    else if (a === 'stop') st.state = 'idle'
    else if (a === 'home') { st.state = 'returning'; phaseT = 0 }
    else if (a !== 'locate') return json(req, res, 400, { ok: false, error: `unknown action ${a}` })
    push(); return json(req, res, 200, { ok: true, action: a })
  }
  if (p === '/api/fan') { st.fan = b.level; push(); return json(req, res, 200, { ok: true }) }
  if (p === '/api/water') { st.water = b.level; push(); return json(req, res, 200, { ok: true }) }
  if (p === '/api/rooms/clean') {
    const ids = (b.rooms || []).map(Number).filter((id) => ROOMS.some((r) => r.id === id))
    if (!ids.length) return json(req, res, 400, { ok: false, error: 'no rooms' })
    console.log('[mock] Räume reinigen', ids, '× ' + (b.passes || 1))
    plan = ids; st.state = 'cleaning'; st.clean_area = 0; st.clean_time = 0; phaseT = 0; push()
    return json(req, res, 200, { ok: true, frame: 'aa00…' })
  }
  if (p === '/api/goto') {
    if (!Number.isFinite(Number(b.x)) || !Number.isFinite(Number(b.y))) return json(req, res, 400, { ok: false, error: 'x/y fehlen' })
    console.log('[mock] goto cmd', b.x, b.y, '→ px', (Number(b.x) + ORIGIN[0]) / 10, (ORIGIN[1] - Number(b.y)) / 10)
    st.state = 'cleaning'; phaseT = 30; push(); return json(req, res, 200, { ok: true, frame: 'aa0005160000' })
  }
  if (p === '/api/mapping') { st.state = 'cleaning'; phaseT = 0; push(); return json(req, res, 200, { ok: true }) }
  if (p === '/api/dp') return json(req, res, 200, { ok: true })
  return json(req, res, 404, { ok: false, error: 'not found' })
}).listen(PORT, () => console.log(`[mock] HomeRun-Attrappe auf http://localhost:${PORT} · ${roomInfo.length} Räume · ${wallCells.length} Wandpixel · Route ${route.length} Punkte`))
