/**
 * RoboMapScene — die Saugroboter-Karte in 3D (Claude, Runde 10).
 *
 * Alles wird aus der vorberechneten Fahrt (model.ts) gelesen; pro Bild laufen
 * nur Abtasten der Zeitachse, der Live-LiDAR (Strahlen gegen die Kanten des
 * Grundrisses, Punktwolke mit Dublettenraster) und ein Abdeckungs-Durchgang,
 * der das gefahrene Band in Bürstenbreite in einen Puffer zeichnet. Böden,
 * Wände und Möbel lesen daraus in ihren Shadern, wann sie entdeckt und wo sie
 * gereinigt sind.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls, Environment, Lightformer, RoundedBox } from '@react-three/drei'
import { EffectComposer, Bloom, ToneMapping, Vignette, TiltShift2, ChromaticAberration, Noise } from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { sampleSim, phaseAt, roomProgress, FAN_DE, type RoboSim, type MapFurniture, type MapObstacle, type MapZone, type Phase, type V2 } from './model'
import type { AlignT } from './align'
import { useRobo, RADAR_N, type Live } from './store'
import * as S from './shaders'

const M = (cm: number) => cm / 100
const WALL_H = 0.36
/** Sim-Sekunden pro Bildschirm-Sekunde bei Tempo 1× — Echtzeit wie der echte Roboter; schneller über das Tempo. */
export const PHASE_SPEED: Record<Phase, number> = { map: 1, clean: 1, return: 1, empty: 1, charge: 1, done: 0 }
const hDisp = (h: number) => Math.min(0.33, Math.max(0.06, 0.05 + 0.27 * Math.sqrt(h / 200)))
const de1 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/* ══════════════════════════════════════════════════════════════════════
   Ressourcen: Texturen aus den Rastern, Abdeckungs-Puffer, gemeinsame Uniforms
   ══════════════════════════════════════════════════════════════════════ */
function dataTex(data: Uint8Array | Uint16Array, w: number, h: number, type: THREE.TextureDataType) {
  const t = new THREE.DataTexture(data, w, h, THREE.RedFormat, type)
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}

export type Uniforms = ReturnType<typeof makeResources>['U']

function makeResources(sim: RoboSim) {
  const { ox, oy, w, h, cell } = sim.grid
  const N = w * h
  const sh = new Uint16Array(N)
  for (let k = 0; k < N; k++) sh[k] = THREE.DataUtils.toHalfFloat(Math.min(4, sim.seen[k]))
  const c8 = new Uint8Array(N), d8 = new Uint8Array(N)
  for (let k = 0; k < N; k++) { c8[k] = Math.min(255, Math.round((sim.clear[k] / 80) * 255)); d8[k] = Math.round(Math.min(1, sim.dirt[k]) * 255) }
  const seen = dataTex(sh, w, h, THREE.HalfFloatType), clear = dataTex(c8, w, h, THREE.UnsignedByteType), dirt = dataTex(d8, w, h, THREE.UnsignedByteType)
  const bounds = new THREE.Vector4(M(ox), M(oy), M(w * cell), M(h * cell))
  const aspect = bounds.z / bounds.w, long = 2048
  const cw = aspect >= 1 ? long : Math.round(long * aspect), ch = aspect >= 1 ? Math.round(long / aspect) : long
  const coverRT = new THREE.WebGLRenderTarget(cw, ch, { depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false })
  const wetRT = new THREE.WebGLRenderTarget(Math.round(cw / 2), Math.round(ch / 2), { depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false })
  const U = {
    uTime: { value: 0 }, uMapT: { value: 0 }, uS: { value: 0 }, uRobot: { value: new THREE.Vector2() },
    uBounds: { value: bounds }, uSeen: { value: seen as THREE.Texture }, uClear: { value: clear as THREE.Texture }, uDirt: { value: dirt as THREE.Texture },
    uCover: { value: coverRT.texture as THREE.Texture }, uCoverTexel: { value: new THREE.Vector2(1 / cw, 1 / ch) },
    uHeat: { value: 0 }, uPx: { value: 1 }, uPxWorld: { value: 0.001 },
    uWet: { value: wetRT.texture as THREE.Texture }, uWetOn: { value: 1 }, uT: { value: 0 },
  }
  const center = new THREE.Vector3(bounds.x + bounds.z / 2, 0, bounds.y + bounds.w / 2)
  const span = Math.hypot(bounds.z, bounds.w)
  return { U, coverRT, wetRT, center, span, dispose: () => { seen.dispose(); clear.dispose(); dirt.dispose(); coverRT.dispose(); wetRT.dispose() } }
}

/* ── Geometrien ── */
function buildFloors(sim: RoboSim) {
  const pos: number[] = [], col: number[] = [], skip: number[] = []
  const c = new THREE.Color()
  for (const r of sim.rooms) {
    const contour = r.poly.map((p) => new THREE.Vector2(M(p.x), M(p.y)))
    const tris = THREE.ShapeUtils.triangulateShape(contour, [])
    c.set(r.color)
    for (const t of tris) for (const i of t) { pos.push(contour[i].x, 0, contour[i].y); col.push(c.r, c.g, c.b); skip.push(r.skipped ? 1 : 0) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('aSkip', new THREE.Float32BufferAttribute(skip, 1))
  return g
}

export function buildWalls(sim: Pick<RoboSim, 'walls'>) {
  const parts: THREE.BufferGeometry[] = []
  for (const p of sim.walls) {
    const ax = M(p.a.x), az = M(p.a.y), bx = M(p.b.x), bz = M(p.b.y)
    const L = Math.hypot(bx - ax, bz - az); if (L < 0.005) continue
    const ux = (bx - ax) / L, uz = (bz - az) / L, e0 = M(p.extA), e1 = M(p.extB), len = L + e0 + e1
    const g = new THREE.BoxGeometry(len, WALL_H, M(p.t), Math.max(1, Math.ceil(len / 0.18)), 1, 1)
    const pa = g.getAttribute('position'), aV = new Float32Array(pa.count), aK = new Float32Array(pa.count).fill(p.win ? 1 : 0)
    for (let i = 0; i < pa.count; i++) aV[i] = pa.getY(i) / WALL_H + 0.5
    g.setAttribute('aV', new THREE.BufferAttribute(aV, 1)); g.setAttribute('aKind', new THREE.BufferAttribute(aK, 1))
    g.rotateY(-Math.atan2(uz, ux))
    g.translate(ax - ux * e0 + (ux * len) / 2, WALL_H / 2, az - uz * e0 + (uz * len) / 2)
    parts.push(g)
  }
  if (!parts.length) return new THREE.BufferGeometry()
  const merged = mergeGeometries(parts, false)
  parts.forEach((g) => g.dispose())
  return merged
}

/** Möbel: Glaskörper (Flächen) und leuchtende Kanten, jeweils mit Aufdeck-Zeit je Ecke. */
export function buildFurniture(sim: Pick<RoboSim, 'furniture'>) {
  const faces: THREE.BufferGeometry[] = []
  const ep: number[] = [], er: number[] = []
  const box = (cx: number, cz: number, w: number, d: number, y0: number, y1: number, rot: number, rev: number) => {
    const g = new THREE.BoxGeometry(w, y1 - y0, d)
    const pa = g.getAttribute('position'), aV = new Float32Array(pa.count), aR = new Float32Array(pa.count).fill(rev)
    for (let i = 0; i < pa.count; i++) aV[i] = (pa.getY(i) + (y1 - y0) / 2 + y0) / 0.34
    g.setAttribute('aV', new THREE.BufferAttribute(aV, 1)); g.setAttribute('aReveal', new THREE.BufferAttribute(aR, 1))
    g.deleteAttribute('uv')
    g.rotateY(-rot); g.translate(cx, (y0 + y1) / 2, cz)
    faces.push(g)
    const cs = Math.cos(rot), sn = Math.sin(rot)
    const corner = (sx: number, sz: number, y: number) => [cx + (sx * w / 2) * cs - (sz * d / 2) * sn, y, cz + (sx * w / 2) * sn + (sz * d / 2) * cs]
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    for (let i = 0; i < 4; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % 4]
      ep.push(...corner(ax, az, y1), ...corner(bx, bz, y1), ...corner(ax, az, y0 + 0.002), ...corner(bx, bz, y0 + 0.002), ...corner(ax, az, y0), ...corner(ax, az, y1))
      er.push(rev, rev, rev, rev, rev, rev)
    }
  }
  const cyl = (cx: number, cz: number, r: number, y1: number, rev: number) => {
    const g = new THREE.CylinderGeometry(r, r * 0.92, y1, 20, 1)
    const pa = g.getAttribute('position'), aV = new Float32Array(pa.count), aR = new Float32Array(pa.count).fill(rev)
    for (let i = 0; i < pa.count; i++) aV[i] = (pa.getY(i) + y1 / 2) / 0.34
    g.setAttribute('aV', new THREE.BufferAttribute(aV, 1)); g.setAttribute('aReveal', new THREE.BufferAttribute(aR, 1))
    g.deleteAttribute('uv')
    g.translate(cx, y1 / 2, cz)
    faces.push(g)
    for (let i = 0; i < 20; i++) {
      const a0 = (i / 20) * Math.PI * 2, a1 = ((i + 1) / 20) * Math.PI * 2
      ep.push(cx + Math.cos(a0) * r, y1, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, y1, cz + Math.sin(a1) * r)
      er.push(rev, rev)
    }
  }
  for (const f of sim.furniture) {
    const hh = hDisp(f.h), cx = M(f.c.x), cz = M(f.c.y), w = M(f.w), d = M(f.d)
    if (f.kind === 'solid') box(cx, cz, w, d, 0, hh, f.rot, f.reveal)
    else if (f.kind === 'round') cyl(cx, cz, Math.min(w, d) * (/^(toilet|bidet)/.test(f.fid) ? 0.42 : 0.36), hh, f.reveal)
    else {
      box(cx, cz, w, d, hh - 0.022, hh, f.rot, f.reveal)
      const ins = Math.min(0.06, w / 4, d / 4), cs = Math.cos(f.rot), sn = Math.sin(f.rot)
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const lx = sx * (w / 2 - ins), lz = sz * (d / 2 - ins)
        box(cx + lx * cs - lz * sn, cz + lx * sn + lz * cs, 0.03, 0.03, 0, hh - 0.022, f.rot, f.reveal)
      }
    }
  }
  const faceGeo = faces.length ? mergeGeometries(faces, false) : new THREE.BufferGeometry()
  faces.forEach((g) => g.dispose())
  const edgeGeo = new THREE.BufferGeometry()
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3))
  edgeGeo.setAttribute('aReveal', new THREE.Float32BufferAttribute(er, 1))
  return { faceGeo, edgeGeo }
}

function buildCarpets(items: MapFurniture[]) {
  const pos: number[] = [], uv: number[] = [], size: number[] = []
  for (const f of items) {
    const cs = Math.cos(f.rot), sn = Math.sin(f.rot), w = M(f.w), d = M(f.d), cx = M(f.c.x), cz = M(f.c.y)
    const P = (sx: number, sz: number) => { pos.push(cx + (sx * w / 2) * cs - (sz * d / 2) * sn, 0.004, cz + (sx * w / 2) * sn + (sz * d / 2) * cs); uv.push(sx, sz); size.push(w, d) }
    P(-1, -1); P(1, -1); P(1, 1); P(-1, -1); P(1, 1); P(-1, 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 2))
  return g
}

/** Das Fahrband: je Schlüsselbild zwei Ecken, Seitenvektor, Wegmeter, Fahrtart, Bahn-Parität. */
function buildRibbon(sim: RoboSim) {
  const idx: number[] = []
  let lx = NaN, ly = NaN
  for (let i = 0; i < sim.n; i++) {
    if (Number.isNaN(lx) || (sim.kx[i] - lx) ** 2 + (sim.ky[i] - ly) ** 2 > 0.36) { idx.push(i); lx = sim.kx[i]; ly = sim.ky[i] }
  }
  const m = idx.length
  const pos = new Float32Array(m * 6), side = new Float32Array(m * 4), sgn = new Float32Array(m * 2), aS = new Float32Array(m * 2), kind = new Float32Array(m * 2), par = new Float32Array(m * 2)
  const aT = new Float32Array(m * 2), aM = new Float32Array(m * 2)
  for (let q = 0; q < m; q++) {
    const i = idx[q], ip = idx[Math.max(0, q - 1)], inx = idx[Math.min(m - 1, q + 1)]
    let tx = sim.kx[inx] - sim.kx[ip], tz = sim.ky[inx] - sim.ky[ip]
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l
    for (let v = 0; v < 2; v++) {
      const o = q * 2 + v
      pos[o * 3] = M(sim.kx[i]); pos[o * 3 + 1] = 0.009; pos[o * 3 + 2] = M(sim.ky[i])
      side[o * 2] = -tz; side[o * 2 + 1] = tx; sgn[o] = v ? 1 : -1
      aS[o] = sim.ks[i]; kind[o] = sim.kk[i]; par[o] = sim.kp[i]
      aT[o] = sim.kt[i]; aM[o] = sim.km ? sim.km[i] : 0
    }
  }
  const index = new Uint32Array(Math.max(0, m - 1) * 6)
  for (let q = 0; q < m - 1; q++) { const a = q * 2; index.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], q * 6) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 2))
  g.setAttribute('aSgn', new THREE.BufferAttribute(sgn, 1))
  g.setAttribute('aS', new THREE.BufferAttribute(aS, 1))
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1))
  g.setAttribute('aPar', new THREE.BufferAttribute(par, 1))
  g.setAttribute('aT', new THREE.BufferAttribute(aT, 1))
  g.setAttribute('aM', new THREE.BufferAttribute(aM, 1))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}

function buildDust(sim: RoboSim) {
  const n = sim.dust.n, pos = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { pos[i * 3] = M(sim.dust.x[i]); pos[i * 3 + 1] = 0.012; pos[i * 3 + 2] = M(sim.dust.y[i]) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aSize', new THREE.BufferAttribute(sim.dust.size, 1))
  g.setAttribute('aCollect', new THREE.BufferAttribute(sim.dust.collect, 1))
  g.setAttribute('aTone', new THREE.BufferAttribute(sim.dust.tone, 1))
  return g
}

/* ══════════════════════════════════════════════════════════════════════
   Uhr und Abtastung
   ══════════════════════════════════════════════════════════════════════ */
function SimDriver({ sim, live, U }: { sim: RoboSim; live: Live; U: Uniforms }) {
  const tick = useRef(0)
  // Kartierungs-Auftakt (nur echte Karte): Welle von der Station durch die Wohnung, je Szene einmal
  const introAt = useRef<number | null>(null)
  useEffect(() => { introAt.current = null }, [sim])
  const gl = useThree((s) => s.gl), camera = useThree((s) => s.camera), size = useThree((s) => s.size)
  useFrame((_, dt) => {
    const d = Math.min(dt, 0.1)
    const hud = useRobo.getState()
    live.display += d
    if (sim.live) {
      // echte Route: in wenigen Sekunden nachzeichnen, dann am Ende stehen bleiben
      const end = sim.T.cleanEnd
      if (hud.playing) live.t = Math.min(end, live.t + d * Math.max(40, (end - live.t) * 0.7) * hud.speed)
    } else if (hud.playing) live.t = Math.min(sim.T.chargeEnd, live.t + d * PHASE_SPEED[phaseAt(sim, live.t)] * hud.speed)
    const st = sampleSim(sim, live.t, live.st)
    if (sim.live) {
      const replay = sim.live.hasRoute && live.t < sim.T.cleanEnd - 0.5
      st.battery = live.battery
      live.hidden = !replay && live.robotPhase === null
      if (replay) st.phase = 'clean'
      else {
        st.phase = live.robotPhase ?? 'done'
        if (st.phase === 'charge' || st.phase === 'empty' || !sim.live.hasRoute) { st.x = sim.dock.robot.x; st.y = sim.dock.robot.y; st.h = Math.atan2(sim.dock.n.y, sim.dock.n.x); st.kind = 0 }
      }
    }
    const T = sim.T
    live.mapT = live.t <= T.mapEnd ? live.t / Math.max(1, T.mapEnd) : 1 + (live.t - T.mapEnd) / Math.max(1, T.returnEnd - T.mapEnd)
    if (sim.live) {
      // Ohne Route blieb mapT bei 0 und die ganze Karte verborgen. Jetzt: Auftakt läuft auf 1, danach immer sichtbar.
      if (introAt.current == null) introAt.current = live.display
      const k = Math.min(1, Math.max(0, (live.display - introAt.current - 0.35) / 2.9))
      const intro = k >= 1 ? 1 : 1 - Math.pow(1 - k, 2.4)
      live.mapT = k >= 1 ? Math.max(1, live.mapT) : Math.min(intro, Math.max(live.mapT, intro))
    }
    if (Math.abs(st.h - live.heading) > 4) live.heading = st.h
    live.heading += (st.h - live.heading) * (1 - Math.exp(-d * 15))
    U.uTime.value = live.display
    U.uMapT.value = live.mapT
    U.uS.value = st.s
    U.uRobot.value.set(M(st.x), M(st.y))
    U.uHeat.value += ((hud.layers.heat ? 1 : 0) - U.uHeat.value) * (1 - Math.exp(-d * 5))
    U.uWetOn.value += ((hud.layers.wet ? 1 : 0) - U.uWetOn.value) * (1 - Math.exp(-d * 5))
    U.uT.value = live.t
    U.uPx.value = gl.getPixelRatio()
    U.uPxWorld.value = (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360)) / Math.max(1, size.height)
    tick.current += d
    if (tick.current > 0.1) {
      tick.current = 0
      hud.set({ t: live.t, s: st.s, x: st.x, y: st.y, phase: st.phase, room: st.room, battery: st.battery, pa: st.pa, carpet: st.carpet, points: live.points, water: st.water, mop: st.mop, fan: st.fan, area: st.area })
    }
  }, -3)
  return null
}

/** Zeichnet das gefahrene Band in Bürstenbreite in den Abdeckungs-Puffer (vor dem eigentlichen Bild). */
function CoveragePass({ ribbon, U, rt }: { ribbon: THREE.BufferGeometry; U: Uniforms; rt: THREE.WebGLRenderTarget }) {
  const gl = useThree((s) => s.gl)
  const { scene, cam, mat } = useMemo(() => {
    const scene = new THREE.Scene()
    const mat = new THREE.ShaderMaterial({ vertexShader: S.coverVert, fragmentShader: S.coverFrag, uniforms: { uBounds: U.uBounds, uS: U.uS, uW: { value: 0.27 } }, depthTest: false, depthWrite: false })
    const mesh = new THREE.Mesh(ribbon, mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    return { scene, cam: new THREE.OrthographicCamera(), mat }
  }, [ribbon, U])
  useEffect(() => () => mat.dispose(), [mat])
  const prevClear = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    const prev = gl.getRenderTarget()
    gl.getClearColor(prevClear)
    const pa = gl.getClearAlpha()
    gl.setRenderTarget(rt)
    gl.setClearColor(0x000000, 0)
    gl.clear(true, false, false)
    gl.render(scene, cam)
    gl.setRenderTarget(prev)
    gl.setClearColor(prevClear, pa)
  }, -1)
  return null
}

/** Zeichnet die gewischte Spur (mit Abtrocknen) in den Nässe-Puffer; Maximum statt Summe. */
function WetPass({ ribbon, U, rt }: { ribbon: THREE.BufferGeometry; U: Uniforms; rt: THREE.WebGLRenderTarget }) {
  const gl = useThree((s) => s.gl)
  const { scene, cam, mat } = useMemo(() => {
    const scene = new THREE.Scene()
    const mat = new THREE.ShaderMaterial({
      vertexShader: S.wetVert, fragmentShader: S.wetFrag, uniforms: { uBounds: U.uBounds, uT: U.uT, uW: { value: 0.25 } },
      depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    })
    const mesh = new THREE.Mesh(ribbon, mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    return { scene, cam: new THREE.OrthographicCamera(), mat }
  }, [ribbon, U])
  useEffect(() => () => mat.dispose(), [mat])
  const prevClear = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    if (U.uWetOn.value < 0.003) return
    const prev = gl.getRenderTarget()
    gl.getClearColor(prevClear)
    const pa = gl.getClearAlpha()
    gl.setRenderTarget(rt)
    gl.setClearColor(0x000000, 0)
    gl.clear(true, false, false)
    gl.render(scene, cam)
    gl.setRenderTarget(prev)
    gl.setClearColor(prevClear, pa)
  }, -1)
  return null
}

function Ground({ center, span, U }: { center: THREE.Vector3; span: number; U: Uniforms }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: S.groundVert, fragmentShader: S.groundFrag,
    uniforms: { uCenter: { value: new THREE.Vector2(center.x, center.z) }, uRobot: U.uRobot, uSpan: { value: span * 1.25 }, uTime: U.uTime, uMapping: { value: 1 } },
  }), [center, span, U])
  useEffect(() => () => mat.dispose(), [mat])
  useFrame(() => { mat.uniforms.uMapping.value = U.uMapT.value < 1 ? 1 : Math.max(0, 1 - (U.uMapT.value - 1) * 20) })
  return (
    <mesh position={[center.x, -0.004, center.z]} rotation-x={-Math.PI / 2} material={mat}>
      <planeGeometry args={[span * 4, span * 4]} />
    </mesh>
  )
}

function Floors({ sim, U }: { sim: RoboSim; U: Uniforms }) {
  const geo = useMemo(() => buildFloors(sim), [sim])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: S.floorVert, fragmentShader: S.floorFrag, side: THREE.DoubleSide,
    uniforms: { uSeen: U.uSeen, uClear: U.uClear, uDirt: U.uDirt, uCover: U.uCover, uBounds: U.uBounds, uCoverTexel: U.uCoverTexel, uRobot: U.uRobot, uMapT: U.uMapT, uTime: U.uTime, uHeat: U.uHeat, uGap: { value: sim.live ? 1 : 0 }, uLiveBase: { value: sim.live ? 1 : 0 }, uWet: U.uWet, uWetOn: U.uWetOn },
  }), [U, sim])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <mesh geometry={geo} material={mat} />
}

function Walls({ sim, U }: { sim: RoboSim; U: Uniforms }) {
  const geo = useMemo(() => buildWalls(sim), [sim])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: S.wallVert, fragmentShader: S.wallFrag,
    uniforms: { uSeen: U.uSeen, uBounds: U.uBounds, uMapT: U.uMapT, uRobot: U.uRobot, uTime: U.uTime, uNeon: { value: sim.live ? 1 : 0.35 } },
  }), [U, sim])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}

function Furniture({ sim, U }: { sim: RoboSim; U: Uniforms }) {
  const { faceGeo, edgeGeo } = useMemo(() => buildFurniture(sim), [sim])
  const op = useMemo(() => ({ value: 1 }), [])
  const faceMat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: S.furnVert, fragmentShader: S.furnFrag, uniforms: { uMapT: U.uMapT, uOpacity: op }, transparent: true, depthWrite: false }), [U, op])
  const edgeMat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: S.edgeVert, fragmentShader: S.edgeFrag, uniforms: { uMapT: U.uMapT, uOpacity: op, uColor: { value: new THREE.Color(0.42, 0.55, 1.1) } }, transparent: true, depthWrite: false }), [U, op])
  useEffect(() => () => { faceGeo.dispose(); edgeGeo.dispose(); faceMat.dispose(); edgeMat.dispose() }, [faceGeo, edgeGeo, faceMat, edgeMat])
  useFrame((_, dt) => { const on = useRobo.getState().layers.furniture ? 1 : 0; op.value += (on - op.value) * (1 - Math.exp(-dt * 6)) })
  return (
    <group>
      <mesh geometry={faceGeo} material={faceMat} renderOrder={4} frustumCulled={false} />
      <lineSegments geometry={edgeGeo} material={edgeMat} renderOrder={5} frustumCulled={false} />
    </group>
  )
}

function Carpets({ sim, U }: { sim: RoboSim; U: Uniforms }) {
  const geo = useMemo(() => buildCarpets(sim.carpets), [sim])
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: S.carpetVert, fragmentShader: S.carpetFrag, uniforms: { uSeen: U.uSeen, uCover: U.uCover, uBounds: U.uBounds, uMapT: U.uMapT }, transparent: true, depthWrite: false }), [U])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  if (!sim.carpets.length) return null
  return <mesh geometry={geo} material={mat} renderOrder={1} />
}

const ZONE_COL = { nogo: new THREE.Color(1.0, 0.42, 0.18), nomop: new THREE.Color(0.22, 0.82, 1.0), vwall: new THREE.Color(1.0, 0.42, 0.18) }
/** Sperrzonen, Wischverbote und virtuelle Wände — wie in der Roboter-App */
function Zones({ sim, live, U }: { sim: RoboSim; live: Live; U: Uniforms }) {
  const list: MapZone[] = useMemo(() => sim.zones ?? (sim.nogo ? [{ kind: 'nogo', poly: sim.nogo.poly, c: sim.nogo.c, label: sim.nogo.label }] : []), [sim])
  return <>{list.map((z, i) => (z.kind === 'vwall' ? <VWall key={i} z={z} sim={sim} live={live} U={U} /> : <ZoneRect key={i} z={z} sim={sim} live={live} U={U} />))}</>
}
function zoneReveal(sim: RoboSim, p: V2) {
  const { ox, oy, w: gw, cell } = sim.grid
  const k = Math.floor((p.y - oy) / cell) * gw + Math.floor((p.x - ox) / cell)
  return sim.seen[k] ?? 4
}
function ZoneRect({ z, sim, live, U }: { z: MapZone; sim: RoboSim; live: Live; U: Uniforms }) {
  const box = useMemo(() => {
    const xs = z.poly.map((p) => p.x), ys = z.poly.map((p) => p.y)
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    return { w: M(x1 - x0), d: M(y1 - y0), cx: M((x0 + x1) / 2), cz: M((y0 + y1) / 2), rev: zoneReveal(sim, z.c) }
  }, [z, sim])
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: S.nogoVert, fragmentShader: S.nogoFrag, uniforms: { uTime: U.uTime, uRev: { value: 0 }, uSize: { value: new THREE.Vector2(box.w, box.d) }, uColor: { value: ZONE_COL[z.kind] } }, transparent: true, depthWrite: false }), [U, box, z.kind])
  useEffect(() => () => mat.dispose(), [mat])
  const [on, setOn] = useState(false)
  useFrame(() => {
    const r = Math.min(1, Math.max(0, (live.mapT - box.rev) / 0.03))
    mat.uniforms.uRev.value = r
    if ((r > 0.5) !== on) setOn(r > 0.5)
  })
  return (
    <group position={[box.cx, z.kind === 'nomop' ? 0.0065 : 0.006, box.cz]}>
      <mesh rotation-x={-Math.PI / 2} material={mat} renderOrder={2}><planeGeometry args={[box.w, box.d]} /></mesh>
      {on && <Html center position={[0, 0.06, 0]} zIndexRange={[18, 0]} style={{ pointerEvents: 'none' }}><div className={'rm-tag ' + (z.kind === 'nomop' ? 'nomop' : 'nogo')}><i />{z.label}</div></Html>}
    </group>
  )
}
function VWall({ z, sim, live, U }: { z: MapZone; sim: RoboSim; live: Live; U: Uniforms }) {
  const a = z.a!, b = z.b!
  const L = M(Math.hypot(b.x - a.x, b.y - a.y)), ang = Math.atan2(b.y - a.y, b.x - a.x)
  const rev = useMemo(() => zoneReveal(sim, z.c), [sim, z.c])
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: S.vwallVert, fragmentShader: S.vwallFrag, uniforms: { uTime: U.uTime, uLen: { value: L }, uColor: { value: ZONE_COL.vwall } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), [U, L])
  useEffect(() => () => mat.dispose(), [mat])
  const ref = useRef<THREE.Group>(null)
  useFrame(() => { if (ref.current) ref.current.visible = live.mapT >= rev + 0.01 })
  return (
    <group ref={ref} position={[M(z.c.x), 0, M(z.c.y)]} rotation-y={-ang}>
      <mesh position={[0, 0.07, 0]} material={mat} renderOrder={3}><planeGeometry args={[L, 0.14]} /></mesh>
      <mesh position={[0, 0.004, 0]} rotation-x={-Math.PI / 2} renderOrder={3}><planeGeometry args={[L, 0.012]} /><meshBasicMaterial color={new THREE.Color(2.6, 1.1, 0.45)} transparent opacity={0.9} depthWrite={false} /></mesh>
      <Html center position={[0, 0.2, 0]} zIndexRange={[18, 0]} style={{ pointerEvents: 'none' }}><div className="rm-tag nogo"><i />{z.label}</div></Html>
    </group>
  )
}

function PathRibbon({ ribbon, U }: { ribbon: THREE.BufferGeometry; U: Uniforms }) {
  const op = useMemo(() => ({ value: 1 }), [])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: S.pathVert, fragmentShader: S.pathFrag,
    uniforms: { uS: U.uS, uTime: U.uTime, uW: { value: 0.022 }, uPxWorld: U.uPxWorld, uOpacity: op },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
  }), [U, op])
  useEffect(() => () => mat.dispose(), [mat])
  useFrame((_, dt) => { const on = useRobo.getState().layers.path ? 1 : 0; op.value += (on - op.value) * (1 - Math.exp(-dt * 6)) })
  return <mesh geometry={ribbon} material={mat} renderOrder={6} frustumCulled={false} />
}

function Dust({ sim, U }: { sim: RoboSim; U: Uniforms }) {
  const geo = useMemo(() => buildDust(sim), [sim])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: S.dustVert, fragmentShader: S.dustFrag,
    uniforms: { uS: U.uS, uPx: U.uPx, uTime: U.uTime, uMapT: U.uMapT, uRobot: U.uRobot },
    transparent: true, depthWrite: false, premultipliedAlpha: true,
  }), [U])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  const ref = useRef<THREE.Points>(null)
  useFrame(() => { if (ref.current) ref.current.visible = useRobo.getState().layers.dust })
  return <points ref={ref} geometry={geo} material={mat} renderOrder={7} frustumCulled={false} />
}

/* ══════════════════════════════════════════════════════════════════════
   Live-LiDAR: Strahlen gegen die Kanten, Punktwolke, Radar-Fächer
   ══════════════════════════════════════════════════════════════════════ */
const CAP = 170000, FAN_N = 120, RANGE = 800

function Lidar({ sim, live, U }: { sim: RoboSim; live: Live; U: Uniforms }) {
  const res = useMemo(() => {
    const { w, h, cell } = sim.grid
    const occW = Math.ceil((w * cell) / 2), occH = Math.ceil((h * cell) / 2)
    const segs = new Float32Array(sim.segs.length * 6)
    sim.segs.forEach((s, i) => segs.set([s.ax, s.ay, s.bx, s.by, s.k, s.h], i * 6))
    const pos = new Float32Array(CAP * 3), born = new Float32Array(CAP), kind = new Float32Array(CAP), rnd = new Float32Array(CAP)
    const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)
    const aBorn = new THREE.BufferAttribute(born, 1).setUsage(THREE.DynamicDrawUsage)
    const aKind = new THREE.BufferAttribute(kind, 1).setUsage(THREE.DynamicDrawUsage)
    const aRnd = new THREE.BufferAttribute(rnd, 1).setUsage(THREE.DynamicDrawUsage)
    const cloud = new THREE.BufferGeometry()
    cloud.setAttribute('position', aPos); cloud.setAttribute('aBorn', aBorn); cloud.setAttribute('aKind', aKind); cloud.setAttribute('aRand', aRnd)
    cloud.setDrawRange(0, 0)
    const cloudMat = new THREE.ShaderMaterial({ vertexShader: S.cloudVert, fragmentShader: S.cloudFrag, uniforms: { uTime: U.uTime, uPx: U.uPx, uOpacity: { value: 1 }, uSize: { value: 1.15 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true })
    const fanPos = new Float32Array((FAN_N - 1) * 9), fanA = new Float32Array((FAN_N - 1) * 3), fanR = new Float32Array((FAN_N - 1) * 3)
    for (let j = 0; j < FAN_N - 1; j++) fanR.set([0, 1, 1], j * 3)
    const fan = new THREE.BufferGeometry()
    fan.setAttribute('position', new THREE.BufferAttribute(fanPos, 3).setUsage(THREE.DynamicDrawUsage))
    fan.setAttribute('aA', new THREE.BufferAttribute(fanA, 1).setUsage(THREE.DynamicDrawUsage))
    fan.setAttribute('aR', new THREE.BufferAttribute(fanR, 1))
    const fanMat = new THREE.ShaderMaterial({ vertexShader: S.fanVert, fragmentShader: S.fanFrag, uniforms: { uColor: { value: new THREE.Color(0.22, 0.95, 1.3) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, side: THREE.DoubleSide })
    const beamPos = new Float32Array(6)
    const beam = new THREE.BufferGeometry()
    beam.setAttribute('position', new THREE.BufferAttribute(beamPos, 3).setUsage(THREE.DynamicDrawUsage))
    const beamMat = new THREE.LineBasicMaterial({ color: new THREE.Color(1.4, 4.6, 5.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    const dot = document.createElement('canvas'); dot.width = dot.height = 64
    const cx2 = dot.getContext('2d')!
    const gr = cx2.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(160,250,255,.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    cx2.fillStyle = gr; cx2.fillRect(0, 0, 64, 64)
    const dotTex = new THREE.CanvasTexture(dot)
    const hitMat = new THREE.SpriteMaterial({ map: dotTex, color: new THREE.Color(2.2, 5, 6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
    return { occW, occH, occ: new Uint8Array(occW * occH), segs, pos, born, kind, rnd, aPos, aBorn, aKind, aRnd, cloud, cloudMat, fan, fanPos, fanA, fanMat, beam, beamPos, beamMat, hitMat, dotTex }
  }, [sim, U])
  useEffect(() => () => { res.cloud.dispose(); res.cloudMat.dispose(); res.fan.dispose(); res.fanMat.dispose(); res.beam.dispose(); res.beamMat.dispose(); res.hitMat.dispose(); res.dotTex.dispose() }, [res])

  const st = useRef({ count: 0, reset: -1, lx: NaN, ly: NaN, ringA: new Float32Array(FAN_N), ringD: new Float32Array(FAN_N).fill(RANGE), ringX: new Float32Array(FAN_N), ringY: new Float32Array(FAN_N), head: 0 })
  const simSeen = useRef<RoboSim | null>(null)
  const hit = useRef({ k: -1, h: 0 })
  const pts = useRef<THREE.Points>(null), fanRef = useRef<THREE.Mesh>(null), beamRef = useRef<THREE.LineSegments>(null), hitRef = useRef<THREE.Sprite>(null)

  const cast = (x: number, y: number, a: number) => {
    const dx = Math.cos(a), dy = Math.sin(a), sg = res.segs
    let best = RANGE, bk = -1, bh = 0
    for (let i = 0; i < sg.length; i += 6) {
      const ax = sg[i], ay = sg[i + 1], ex = sg[i + 2] - ax, ey = sg[i + 3] - ay
      const den = dx * ey - dy * ex
      if (den > -1e-9 && den < 1e-9) continue
      const qx = ax - x, qy = ay - y
      const t = (qx * ey - qy * ex) / den
      if (t <= 0.5 || t >= best) continue
      const u = (qx * dy - qy * dx) / den
      if (u < 0 || u > 1) continue
      best = t; bk = sg[i + 4]; bh = sg[i + 5]
    }
    hit.current.k = bk; hit.current.h = bh
    return best
  }
  const addHit = (hx: number, hy: number, k: number, hh: number, now: number) => {
    const s = st.current
    const oi = Math.floor((hx - sim.grid.ox) / 2), oj = Math.floor((hy - sim.grid.oy) / 2)
    if (oi < 0 || oj < 0 || oi >= res.occW || oj >= res.occH) return
    const ok = oj * res.occW + oi
    if (res.occ[ok]) return
    res.occ[ok] = 1
    const top = k === 0 ? WALL_H - 0.03 : k === 3 ? 0.44 : k === 2 ? 0.05 : hDisp(hh)
    const rows = k === 2 ? 2 : Math.max(1, Math.round(top / 0.05))
    for (let r = 0; r < rows && s.count < CAP; r++) {
      const c = s.count++
      res.pos[c * 3] = M(hx) + (Math.random() - 0.5) * 0.008
      res.pos[c * 3 + 1] = 0.02 + (rows > 1 ? (r * (top - 0.02)) / (rows - 1) : 0) + (Math.random() - 0.5) * 0.006
      res.pos[c * 3 + 2] = M(hy) + (Math.random() - 0.5) * 0.008
      res.born[c] = now + r * 0.02; res.kind[c] = k; res.rnd[c] = Math.random()
    }
  }
  const scanFrom = (x: number, y: number, rays: number, now: number) => {
    for (let r = 0; r < rays; r++) {
      const a = Math.random() * Math.PI * 2, t = cast(x, y, a)
      if (hit.current.k >= 0) addHit(x + Math.cos(a) * t, y + Math.sin(a) * t, hit.current.k, hit.current.h, now)
    }
  }

  useFrame((_, dt) => {
    const s = st.current
    let start0 = s.count
    if (s.reset !== live.reset || simSeen.current !== sim) {
      simSeen.current = sim
      s.reset = live.reset; s.count = 0; res.occ.fill(0); res.cloud.setDrawRange(0, 0); s.lx = NaN; s.ly = NaN; s.ringD.fill(RANGE); live.points = 0
      start0 = 0
      if (sim.live) { const w = sim.live.wallPts; for (let i = 0; i < w.length; i += 2) addHit(w[i], w[i + 1], 0, 250, live.display - 6 - Math.random() * 2) }
      else if (sim.known) {
        // Karte schon bekannt (wie beim echten Roboter nach der Erstkartierung): Punktwolke aus allen Kanten
        for (const sg of sim.segs) {
          const L = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay), m = Math.max(1, Math.ceil(L / 2.2))
          for (let q = 0; q <= m; q++) addHit(sg.ax + ((sg.bx - sg.ax) * q) / m, sg.ay + ((sg.by - sg.ay) * q) / m, sg.k, sg.h, live.display - 6 - Math.random() * 2)
        }
      }
    }
    let start = Math.min(start0, s.count)
    if (live.skipTo !== null) {
      // Kartierung im Schnelllauf: Punktwolke entlang der Kartierfahrt nachrechnen
      let lx = NaN, ly = NaN
      for (let i = 0; i < sim.n && sim.kt[i] <= live.skipTo; i++) {
        const x = sim.kx[i], y = sim.ky[i]
        if (!Number.isNaN(lx) && (x - lx) ** 2 + (y - ly) ** 2 < 15 * 15) continue
        lx = x; ly = y
        scanFrom(x, y, 150, live.display - 5)
      }
      live.skipTo = null
      start = 0
    }
    const layers = useRobo.getState().layers
    const rs = live.st
    const active = rs.phase === 'map' || rs.phase === 'clean' || rs.phase === 'return'
    const showFan = active && layers.lidar
    if (pts.current) pts.current.visible = layers.lidar
    if (fanRef.current) fanRef.current.visible = showFan
    if (beamRef.current) beamRef.current.visible = showFan
    if (hitRef.current) hitRef.current.visible = showFan
    res.cloudMat.uniforms.uOpacity.value = sim.live || sim.known ? 0.62 : live.mapT < 1 ? 1 : Math.max(0.3, 1 - (live.mapT - 1) * 9)
    if (active) {
      const d = Math.min(dt, 0.05), now = live.display
      const a0 = live.lidarA, a1 = a0 + Math.PI * 2 * 1.6 * d
      live.lidarA = a1
      const x = rs.x, y = rs.y
      if (!Number.isNaN(s.lx)) {
        const dd = Math.hypot(x - s.lx, y - s.ly), sub = Math.min(6, Math.floor(dd / 14))
        for (let q = 1; q <= sub; q++) scanFrom(s.lx + ((x - s.lx) * q) / (sub + 1), s.ly + ((y - s.ly) * q) / (sub + 1), 22, now)
      }
      s.lx = x; s.ly = y
      const n = Math.max(2, Math.ceil((a1 - a0) / ((0.5 * Math.PI) / 180)))
      for (let i = 1; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n, t = cast(x, y, a), k = hit.current.k
        if (k >= 0) addHit(x + Math.cos(a) * t, y + Math.sin(a) * t, k, hit.current.h, now)
        s.ringA[s.head] = a; s.ringD[s.head] = k >= 0 ? t : RANGE; s.ringX[s.head] = x; s.ringY[s.head] = y; s.head = (s.head + 1) % FAN_N
        const rh = live.radarHead
        live.radar[rh * 2] = a - live.heading; live.radar[rh * 2 + 1] = k >= 0 ? t / 100 : -1
        live.radarHead = (rh + 1) % RADAR_N
      }
      scanFrom(x, y, rs.phase === 'map' ? 70 : 24, now)
      // Fächer
      const cx = M(x), cz = M(y), Y = 0.104
      for (let j = 0; j < FAN_N - 1; j++) {
        const i0 = (s.head - 1 - j + FAN_N * 2) % FAN_N, i1 = (s.head - 2 - j + FAN_N * 2) % FAN_N
        const al = Math.pow(1 - j / (FAN_N - 1), 1.8) * 0.42
        const d0 = Math.min(620, s.ringD[i0]) / 100, d1 = Math.min(620, s.ringD[i1]) / 100
        const ox0 = M(s.ringX[i0]), oz0 = M(s.ringY[i0]), ox1 = M(s.ringX[i1]), oz1 = M(s.ringY[i1])
        const far = (s.ringX[i0] - s.ringX[i1]) ** 2 + (s.ringY[i0] - s.ringY[i1]) ** 2 > 400
        res.fanPos.set([ox0, Y, oz0, ox0 + Math.cos(s.ringA[i0]) * d0, Y, oz0 + Math.sin(s.ringA[i0]) * d0, ox1 + Math.cos(s.ringA[i1]) * d1, Y, oz1 + Math.sin(s.ringA[i1]) * d1], j * 9)
        const aj = far ? 0 : al
        res.fanA[j * 3] = aj; res.fanA[j * 3 + 1] = aj; res.fanA[j * 3 + 2] = aj
      }
      res.fan.attributes.position.needsUpdate = true
      res.fan.attributes.aA.needsUpdate = true
      res.fan.computeBoundingSphere()
      const ih = (s.head - 1 + FAN_N) % FAN_N, ba = s.ringA[ih], bd = Math.min(RANGE, s.ringD[ih]) / 100
      res.beamPos.set([cx, Y, cz, cx + Math.cos(ba) * bd, Y, cz + Math.sin(ba) * bd])
      res.beam.attributes.position.needsUpdate = true
      res.beam.computeBoundingSphere()
      if (hitRef.current) { hitRef.current.position.set(cx + Math.cos(ba) * bd, Y, cz + Math.sin(ba) * bd); hitRef.current.visible = showFan && s.ringD[ih] < RANGE }
    }
    if (s.count > start) {
      res.aPos.clearUpdateRanges(); res.aPos.addUpdateRange(start * 3, (s.count - start) * 3); res.aPos.needsUpdate = true
      for (const a of [res.aBorn, res.aKind, res.aRnd]) { a.clearUpdateRanges(); a.addUpdateRange(start, s.count - start); a.needsUpdate = true }
      res.cloud.setDrawRange(0, s.count)
    }
    live.points = s.count
  }, -1)

  return (
    <group>
      <points ref={pts} geometry={res.cloud} material={res.cloudMat} renderOrder={9} frustumCulled={false} />
      <mesh ref={fanRef} geometry={res.fan} material={res.fanMat} renderOrder={10} frustumCulled={false} />
      <lineSegments ref={beamRef} geometry={res.beam} material={res.beamMat} renderOrder={11} frustumCulled={false} />
      <sprite ref={hitRef} material={res.hitMat} scale={[0.09, 0.09, 0.09]} renderOrder={12} />
    </group>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   Roboter: Perlweiß, Glasdeckel, drehender LiDAR-Kopf, Statusring, Seitenbürste
   ══════════════════════════════════════════════════════════════════════ */
export function Robot({ live, U }: { live: Live; U: Pick<Uniforms, 'uTime'> }) {
  const root = useRef<THREE.Group>(null), brush = useRef<THREE.Group>(null), slit = useRef<THREE.Group>(null), blur = useRef<THREE.Mesh>(null), pad = useRef<THREE.Mesh>(null)
  const res = useMemo(() => {
    const prof = [[0, 0.01], [0.148, 0.01], [0.165, 0.014], [0.1735, 0.026], [0.1755, 0.04], [0.1755, 0.068], [0.1725, 0.08], [0.164, 0.088], [0.15, 0.0915], [0, 0.0915]].map(([r, y]) => new THREE.Vector2(r, y))
    return {
      body: new THREE.LatheGeometry(prof, 96),
      shell: new THREE.MeshPhysicalMaterial({ color: '#eef1f5', roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#070a10', roughness: 0.06, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.05 }),
      dark: new THREE.MeshStandardMaterial({ color: '#15181f', roughness: 0.55, metalness: 0.25 }),
      bumper: new THREE.MeshPhysicalMaterial({ color: '#d3d9e1', roughness: 0.42, clearcoat: 0.6 }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.2, 2.8) }),
      slitMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.5, 0.9) }),
      blade: new THREE.MeshStandardMaterial({ color: '#2c3038', roughness: 0.6 }),
      blurMat: new THREE.MeshBasicMaterial({ color: '#a9b8cf', transparent: true, opacity: 0, depthWrite: false }),
      glow: new THREE.ShaderMaterial({ vertexShader: S.glowVert, fragmentShader: S.glowFrag, uniforms: { uColor: { value: new THREE.Color(0.1, 0.4, 0.5) }, uI: { value: 0.9 }, uRing: { value: 0 }, uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true }),
      halo: new THREE.ShaderMaterial({ vertexShader: S.glowVert, fragmentShader: S.glowFrag, uniforms: { uColor: { value: new THREE.Color(0.1, 0.4, 0.5) }, uI: { value: 0.16 }, uRing: { value: 0.85 }, uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true }),
      shadow: new THREE.ShaderMaterial({ vertexShader: S.glowVert, fragmentShader: S.shadowFrag, uniforms: { uI: { value: 0.75 } }, transparent: true, depthWrite: false }),
      padMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.16, 0.2), transparent: true, opacity: 0.95, depthWrite: false }),
      padGlow: new THREE.ShaderMaterial({ vertexShader: S.glowVert, fragmentShader: S.glowFrag, uniforms: { uColor: { value: new THREE.Color(0.1, 0.5, 1.0) }, uI: { value: 0 }, uRing: { value: 0 }, uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true }),
    }
  }, [U])
  useEffect(() => () => { for (const v of Object.values(res)) (v as { dispose?: () => void }).dispose?.() }, [res])
  const col = useMemo(() => new THREE.Color(), [])
  useFrame((_, dt) => {
    const g = root.current; if (!g) return
    const st = live.st
    g.position.set(M(st.x), 0, M(st.y))
    g.rotation.y = -live.heading
    g.visible = !live.hidden
    const cleaning = st.phase === 'clean' && (st.kind === 2 || st.kind === 3)
    if (brush.current) brush.current.rotation.y -= dt * (cleaning ? 26 : st.phase === 'clean' ? 9 : 0)
    if (blur.current) (blur.current.material as THREE.MeshBasicMaterial).opacity = cleaning ? 0.16 : 0
    if (slit.current) slit.current.rotation.y = -(live.lidarA - live.heading)
    const p = st.phase, tt = live.display
    if (p === 'map') col.setRGB(1.5, 0.85, 3.2)
    else if (p === 'clean') col.setRGB(0.3, 2.2, 2.8)
    else if (p === 'return') col.setRGB(3.0, 1.55, 0.3)
    else { const b = 0.5 + 0.5 * Math.sin(tt * (p === 'empty' ? 7 : 2.2)); col.setRGB(0.25 + 0.2 * b, 1.2 + 1.6 * b, 0.6 + 0.7 * b) }
    res.led.color.copy(col)
    const wetK = st.phase === 'clean' ? st.mop / 3 : 0
    res.padMat.color.setRGB(0.12 + 0.25 * wetK, 0.16 + 1.1 * wetK, 0.2 + 1.9 * wetK)
    res.padGlow.uniforms.uI.value += (wetK * 0.9 - res.padGlow.uniforms.uI.value) * Math.min(1, dt * 6)
    if (pad.current) pad.current.position.x = -0.1 + (wetK > 0 ? Math.sin(tt * 260) * 0.0018 : 0)
    res.glow.uniforms.uColor.value.copy(col).multiplyScalar(0.36)
    res.halo.uniforms.uColor.value.copy(col).multiplyScalar(0.5)
  })
  return (
    <group ref={root}>
      <mesh geometry={res.body} material={res.shell} />
      <mesh position={[0, 0.0925, 0]} material={res.glass}><cylinderGeometry args={[0.136, 0.136, 0.003, 96]} /></mesh>
      <mesh position={[0, 0.046, 0]} material={res.bumper}><cylinderGeometry args={[0.1768, 0.1768, 0.05, 64, 1, true, Math.PI / 2 - 1.75, 3.5]} /></mesh>
      <group position={[0.035, 0, 0]}>
        <mesh position={[0, 0.108, 0]} material={res.dark}><cylinderGeometry args={[0.042, 0.045, 0.032, 48]} /></mesh>
        <mesh position={[0, 0.1255, 0]} material={res.glass}><cylinderGeometry args={[0.039, 0.042, 0.004, 48]} /></mesh>
        <group ref={slit}><mesh position={[0.0438, 0.108, 0]} material={res.slitMat}><boxGeometry args={[0.004, 0.006, 0.014]} /></mesh></group>
        <mesh position={[0, 0.0935, 0]} rotation-x={Math.PI / 2} material={res.led}><torusGeometry args={[0.056, 0.0026, 10, 96]} /></mesh>
      </group>
      <mesh position={[0.1745, 0.058, 0]} material={res.glass}><boxGeometry args={[0.006, 0.016, 0.05]} /></mesh>
      <mesh position={[0.177, 0.058, 0.028]} material={res.led}><sphereGeometry args={[0.0025, 10, 10]} /></mesh>
      <group position={[0.118, 0.006, 0.112]} ref={brush}>
        {[0, 1, 2].map((i) => <mesh key={i} rotation-y={(i * Math.PI * 2) / 3} material={res.blade}><boxGeometry args={[0.17, 0.0012, 0.004]} /></mesh>)}
        <mesh ref={blur} rotation-x={-Math.PI / 2} position={[0, 0.001, 0]} material={res.blurMat}><circleGeometry args={[0.085, 32]} /></mesh>
      </group>
      <mesh position={[0, 0.0025, 0]} rotation-x={-Math.PI / 2} material={res.glow}><planeGeometry args={[1.0, 1.0]} /></mesh>
      <mesh position={[0, 0.003, 0]} rotation-x={-Math.PI / 2} material={res.halo}><planeGeometry args={[2.2, 2.2]} /></mesh>
      <mesh position={[0, 0.0015, 0]} rotation-x={-Math.PI / 2} material={res.shadow}><planeGeometry args={[0.5, 0.5]} /></mesh>
      <mesh ref={pad} position={[-0.1, 0.004, 0]} rotation-x={-Math.PI / 2} material={res.padMat} renderOrder={5}><planeGeometry args={[0.11, 0.27]} /></mesh>
      <mesh position={[-0.13, 0.0028, 0]} rotation-x={-Math.PI / 2} material={res.padGlow}><planeGeometry args={[0.5, 0.62]} /></mesh>
    </group>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   Station mit Absaugung
   ══════════════════════════════════════════════════════════════════════ */
export function Dock({ sim, live, U }: { sim: Pick<RoboSim, 'dock'>; live: Live; U: Pick<Uniforms, 'uTime' | 'uPx'> }) {
  const d = sim.dock
  const res = useMemo(() => {
    const n = 70, off = new Float32Array(n), pos = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) off[i] = i / n
    const stream = new THREE.BufferGeometry()
    stream.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    stream.setAttribute('aOff', new THREE.BufferAttribute(off, 1))
    return {
      shell: new THREE.MeshPhysicalMaterial({ color: '#e9edf3', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.14 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#06080d', roughness: 0.05, metalness: 0.55, clearcoat: 1 }),
      dark: new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.5, metalness: 0.3 }),
      strip: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.4, 1.4) }),
      glow: new THREE.ShaderMaterial({ vertexShader: S.glowVert, fragmentShader: S.glowFrag, uniforms: { uColor: { value: new THREE.Color(0.15, 1.1, 0.6) }, uI: { value: 0.4 }, uRing: { value: 0 }, uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true }),
      stream,
      streamMat: new THREE.ShaderMaterial({ vertexShader: S.streamVert, fragmentShader: S.streamFrag, uniforms: { uTime: U.uTime, uOn: { value: 0 }, uPx: U.uPx }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true }),
    }
  }, [U])
  useEffect(() => () => { for (const v of Object.values(res)) (v as { dispose?: () => void }).dispose?.() }, [res])
  useFrame(() => {
    const p = live.st.phase
    const docked = p === 'empty' || p === 'charge' || p === 'done' || live.t < 0.3
    const b = 0.5 + 0.5 * Math.sin(live.display * (p === 'empty' ? 6 : 2))
    if (docked) res.strip.color.setRGB(0.25 + 0.2 * b, 1.2 + 1.8 * b, 0.6 + 0.9 * b)
    else res.strip.color.setRGB(0.2, 1.1, 1.4)
    res.glow.uniforms.uRing.value = p === 'charge' || p === 'empty' ? 0.9 : 0
    res.glow.uniforms.uI.value = docked ? 0.55 : 0.18
    res.streamMat.uniforms.uOn.value = p === 'empty' ? 1 : 0
  })
  return (
    <group position={[M(d.c.x), 0, M(d.c.y)]} rotation-y={-Math.atan2(d.n.y, d.n.x)}>
      <RoundedBox args={[0.4, 0.46, 0.44]} radius={0.035} smoothness={4} position={[0, 0.23, 0]} material={res.shell} />
      <mesh position={[0.2012, 0.3, 0]} material={res.glass}><boxGeometry args={[0.004, 0.24, 0.36]} /></mesh>
      <mesh position={[0.2035, 0.14, 0]} material={res.strip}><boxGeometry args={[0.003, 0.007, 0.3]} /></mesh>
      <RoundedBox args={[0.17, 0.022, 0.19]} radius={0.008} smoothness={2} position={[-0.01, 0.468, -0.1]} material={res.dark} />
      <RoundedBox args={[0.17, 0.022, 0.19]} radius={0.008} smoothness={2} position={[-0.01, 0.468, 0.1]} material={res.dark} />
      <RoundedBox args={[0.46, 0.014, 0.42]} radius={0.006} smoothness={2} position={[0.4, 0.007, 0]} material={res.dark} />
      <mesh position={[0.4, 0.016, 0]} rotation-x={-Math.PI / 2} material={res.glow}><planeGeometry args={[1.2, 1.2]} /></mesh>
      <points geometry={res.stream} material={res.streamMat} frustumCulled={false} />
    </group>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   KI-Hindernisse: Objekt, Erkennungsrahmen, Schild
   ══════════════════════════════════════════════════════════════════════ */
function Obstacle({ o, live, until }: { o: MapObstacle; live: Live; until: number }) {
  const root = useRef<THREE.Group>(null), br = useRef<THREE.LineSegments>(null)
  const res = useMemo(() => {
    let geo: THREE.BufferGeometry, mat: THREE.Material
    if (o.kind === 'kabel') {
      const pts = Array.from({ length: 9 }, (_, i) => new THREE.Vector3((i / 8 - 0.5) * 0.3, 0.007, Math.sin(i * 1.3) * 0.05))
      geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.0055, 8, false)
      mat = new THREE.MeshPhysicalMaterial({ color: '#f2f4f8', roughness: 0.35, clearcoat: 0.6 })
    } else if (o.kind === 'socke') {
      geo = new THREE.CapsuleGeometry(0.028, 0.13, 6, 14); geo.rotateZ(Math.PI / 2); geo.scale(1, 0.55, 1); geo.translate(0, 0.016, 0)
      mat = new THREE.MeshStandardMaterial({ color: '#ff5d8f', roughness: 0.9 })
    } else if (o.kind === 'schuh') {
      geo = new THREE.CapsuleGeometry(0.045, 0.16, 6, 16); geo.rotateZ(Math.PI / 2); geo.scale(1, 0.55, 0.85); geo.translate(0, 0.026, 0)
      mat = new THREE.MeshStandardMaterial({ color: '#8d96a8', roughness: 0.95 })
    } else {
      geo = new THREE.SphereGeometry(0.065, 32, 20); geo.translate(0, 0.065, 0)
      mat = new THREE.MeshPhysicalMaterial({ color: '#ffc531', roughness: 0.4, clearcoat: 0.8 })
    }
    const s = Math.max(0.15, M(o.r) * 2.7) / 2, top = o.kind === 'ball' ? 0.16 : 0.09, c = 0.045
    const e: number[] = []
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0.004, top]) {
      const x = sx * s, z = sz * s
      e.push(x, y, z, x - sx * c, y, z, x, y, z, x, y, z - sz * c, x, y, z, x, y + (y < 0.01 ? c : -c), z)
    }
    const bg = new THREE.BufferGeometry()
    bg.setAttribute('position', new THREE.Float32BufferAttribute(e, 3))
    const bm = new THREE.LineBasicMaterial({ color: new THREE.Color(3.2, 1.9, 0.4), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    return { geo, mat, bg, bm }
  }, [o])
  useEffect(() => () => { res.geo.dispose(); res.mat.dispose(); res.bg.dispose(); res.bm.dispose() }, [res])
  useFrame(() => {
    const g = root.current; if (!g) return
    g.scale.setScalar(Math.max(0.001, Math.min(1, (live.mapT - o.reveal) / 0.03)))
    const since = live.t - o.detectT, det = since >= 0
    if (br.current) {
      br.current.visible = det
      const pop = det ? Math.min(1, since / 40) : 0
      br.current.scale.setScalar(1.7 - 0.7 * (1 - Math.pow(1 - pop, 3)))
      res.bm.opacity = det ? 0.5 + 0.5 * Math.abs(Math.sin(live.display * 4)) : 0
    }
  })
  return (
    <group position={[M(o.p.x), 0, M(o.p.y)]} rotation-y={o.rot} ref={root}>
      <mesh geometry={res.geo} material={res.mat} />
      <lineSegments ref={br} geometry={res.bg} material={res.bm} renderOrder={13} />
      <ObstacleTag o={o} until={until} />
    </group>
  )
}
function ObstacleTag({ o, until }: { o: MapObstacle; until: number }) {
  const t = useRobo((s) => s.t)
  if (!(t >= o.detectT) || t > until) return null
  return <Html center position={[0, 0.27, 0]} zIndexRange={[19, 0]} style={{ pointerEvents: 'none' }}><div className="rm-tag ai"><i />{o.label}<b>{Math.round(o.conf * 100)} %</b></div></Html>
}

/* ══════════════════════════════════════════════════════════════════════
   Raumschilder
   ══════════════════════════════════════════════════════════════════════ */
function RoomLabels({ sim }: { sim: RoboSim }) {
  const t = useRobo((s) => s.t), s = useRobo((s) => s.s), on = useRobo((s) => s.layers.labels), phase = useRobo((s) => s.phase)
  const rx = useRobo((s) => s.x), ry = useRobo((s) => s.y), sel = useRobo((s) => s.sel)
  if (!on) return null
  const T = sim.T
  const mapT = t <= T.mapEnd ? t / Math.max(1, T.mapEnd) : 1 + (t - T.mapEnd) / Math.max(1, T.returnEnd - T.mapEnd)
  return (
    <>
      {sim.rooms.map((r) => {
        const vis = mapT >= r.reveal + 0.01
        const prog = roomProgress(r, s)
        const now = phase === 'clean' && r.order > 0 && s >= r.sStart && s < r.sEnd
        const state = r.skipped ? 'skip' : prog >= 0.999 ? 'done' : now ? 'now' : 'wait'
        return (
          <Html key={r.id} position={[M(r.label.x), 0.42, M(r.label.y)]} center zIndexRange={[16, 0]} style={{ pointerEvents: 'none' }}>
            <div className={`rm-rl ${state}${vis ? ' on' : ''}${sel.includes(r.idx) ? ' sel' : ''}${Math.hypot(r.label.x - rx, r.label.y - ry) < 95 ? ' near' : ''}`} style={{ ['--c' as string]: r.color, ['--p' as string]: prog } as CSSProperties}>
              {r.order > 0 ? <i>{state === 'done' ? '✓' : r.order}</i> : <i>–</i>}
              <span><b>{r.name}</b><small>{state === 'now' ? `${Math.round(prog * 100)} % · ${de1(r.area * prog)} m²` : r.skipped ? r.skipped : `${de1(r.area)} m²`}</small></span>
              {r.set && sim.plan && !r.set.skip && <u className="rm-rl-set" title={`Saugen ${FAN_DE[r.set.fan]} · Wasser ${r.set.water} · ${r.set.passes}×`}><s className={'f' + ['gentle', 'normal', 'strong', 'max'].indexOf(r.set.fan)} /><s className={'w' + ['closed', 'low', 'middle', 'high'].indexOf(r.set.water)} />{r.set.yMop && <s className="y">Y</s>}<b>×{r.set.passes}</b></u>}
              {state === 'now' && <em />}
            </div>
          </Html>
        )
      })}
    </>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   Kameraführung: Regie (Haus → Raum → Station), Draufsicht, Folgen
   ══════════════════════════════════════════════════════════════════════ */
function Director({ sim, live, center }: { sim: RoboSim; live: Live; center: THREE.Vector3 }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null
  const size = useThree((s) => s.size)
  const cur = useRef({ tx: center.x, tz: center.z, r: 20, phi: 0.05, theta: 0.4, init: false, was: true })
  const bb = useMemo(() => sim.rooms.map((r) => { const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y); return { w: M(Math.max(...xs) - Math.min(...xs)), h: M(Math.max(...ys) - Math.min(...ys)) } }), [sim])
  useFrame((_, dt) => {
    const c = controls; if (!c) return
    const hud = useRobo.getState(), cr = cur.current, d = Math.min(dt, 0.1), st = live.st
    const fov = (camera.fov * Math.PI) / 180, aspect = size.width / Math.max(1, size.height)
    const fit = (w: number, h: number) => (Math.max(h, w / aspect) * 0.5) / Math.tan(fov / 2)
    const sx = M(sim.grid.w * sim.grid.cell), sz = M(sim.grid.h * sim.grid.cell)
    const wide = size.width >= 1100
    const houseR = fit(sx * (wide ? 1.45 : 1.05), sz * (wide ? 1.3 : 1.25))
    const portrait = aspect < 0.9
    let tx = center.x, tz = center.z + (portrait ? -sz * 0.06 : sz * 0.05), r = houseR, phi = portrait ? 0.74 : 0.84, theta = 0.42 + 0.3 * Math.sin(live.display * 0.045)
    c.enabled = hud.view === 'orbit'
    if (hud.view === 'orbit' && !hud.director) { cr.was = false; return }
    if (hud.view === 'orbit' && !cr.was) {
      const o = camera.position.clone().sub(c.target)
      cr.r = o.length(); cr.phi = Math.acos(Math.min(1, Math.max(-1, o.y / Math.max(1e-6, cr.r)))); cr.theta = Math.atan2(o.x, o.z); cr.tx = c.target.x; cr.tz = c.target.z; cr.was = true
    }
    if (hud.view === 'top') { phi = 0.0008; theta = 0; r = fit(sx * (wide ? 1.66 : 1.04), sz * (wide ? 1.2 : 1.08)); tz = center.z + (wide ? sz * 0.03 : 0) }
    else if (hud.view === 'follow') { tx = M(st.x); tz = M(st.y); r = 3.0; phi = 0.8; theta = 0.35 }
    else {
      const p = st.phase
      const focus = hud.focus !== null && live.display - hud.focusAt < 10 ? hud.focus : null
      const ri = focus ?? (p === 'clean' && st.room >= 0 ? st.room : -1)
      if (ri >= 0 && sim.rooms[ri]) {
        const room = sim.rooms[ri], b = bb[ri]
        const pullK = portrait ? 0.45 : 0.72
        tx = center.x + (M(room.label.x) - center.x) * pullK; tz = center.z + (M(room.label.y) - center.z) * pullK
        r = Math.min(houseR * (portrait ? 0.95 : 0.8), Math.max(houseR * (portrait ? 0.7 : 0.42), fit(b.w * (wide ? 3.0 : 2.2), b.h * 2.4)))
        phi = portrait ? 0.8 : 0.9
      } else if ((p === 'empty' || p === 'charge') && !sim.live) {
        tx = M(sim.dock.robot.x); tz = M(sim.dock.robot.y); r = Math.max(2.2, houseR * 0.2); phi = 0.98
        theta = Math.atan2(sim.dock.n.x, sim.dock.n.y) + 0.65
      }
      if (live.display < 3.6) { const k = live.display / 3.6, e = k * k * (3 - 2 * k); phi = 0.05 + (phi - 0.05) * e; r = r * (1.45 - 0.45 * e) }
    }
    if (!cr.init) { cr.tx = tx; cr.tz = tz; cr.r = r * 1.45; cr.phi = 0.05; cr.theta = theta; cr.init = true }
    const k = 1 - Math.exp(-d * (hud.view === 'follow' ? 3.2 : hud.view === 'top' ? 2.4 : 1.25))
    cr.tx += (tx - cr.tx) * k; cr.tz += (tz - cr.tz) * k; cr.r += (r - cr.r) * k; cr.phi += (phi - cr.phi) * k
    const dth = Math.atan2(Math.sin(theta - cr.theta), Math.cos(theta - cr.theta)); cr.theta += dth * k
    const sp = Math.sin(cr.phi)
    camera.position.set(cr.tx + cr.r * sp * Math.sin(cr.theta), cr.r * Math.cos(cr.phi), cr.tz + cr.r * sp * Math.cos(cr.theta))
    c.target.set(cr.tx, 0, cr.tz)
    c.update()
  }, -2)
  return null
}

/* ══════════════════════════════════════════════════════════════════════
   Live: Räume antippen, Auswahl leuchten lassen, Fahrziel markieren
   ══════════════════════════════════════════════════════════════════════ */
function LivePicker({ sim }: { sim: RoboSim }) {
  // eigener Strahl gegen die Bodenebene: unabhängig von Kamera-Sonderfällen (Draufsicht) und Overlays
  const gl = useThree((s) => s.gl), camera = useThree((s) => s.camera)
  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3()
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.012)
    let down: { x: number; y: number } | null = null
    const at = (e: MouseEvent) => {
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      if (!ray.ray.intersectPlane(plane, hit)) return null
      const { w, h, cell, ox, oy } = sim.grid
      const x = hit.x * 100, y = hit.z * 100
      const i = Math.floor((x - ox) / cell), j = Math.floor((y - oy) / cell)
      return { room: i < 0 || j < 0 || i >= w || j >= h ? -1 : sim.roomGrid[j * w + i], p: { x, y } }
    }
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY } }
    const moved = (e: MouseEvent) => !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6
    const onClick = (e: MouseEvent) => { if (useRobo.getState().alignOn || moved(e) || e.detail > 1) return; const a = at(e); if (a && a.room >= 0) useRobo.getState().pick?.(a.room, a.p) }
    const onDbl = (e: MouseEvent) => { if (useRobo.getState().alignOn || moved(e)) return; const a = at(e); if (a && a.room >= 0) useRobo.getState().goto?.(a.p) }
    el.addEventListener('pointerdown', onDown); el.addEventListener('click', onClick); el.addEventListener('dblclick', onDbl)
    return () => { el.removeEventListener('pointerdown', onDown); el.removeEventListener('click', onClick); el.removeEventListener('dblclick', onDbl) }
  }, [gl, camera, sim])
  return null
}

/** Ausrichten: Laserpunkte des Roboters über dem Grundriss; Ziehen verschiebt, Umschalt+Ziehen dreht. */
function AlignOverlay({ U }: { U: Uniforms }) {
  const on = useRobo((s) => s.alignOn), T = useRobo((s) => s.alignT), pts = useRobo((s) => s.alignPts)
  const gl = useThree((s) => s.gl), camera = useThree((s) => s.camera)
  const { geo, cx, cy } = useMemo(() => {
    const g = new THREE.BufferGeometry()
    if (!pts) return { geo: g, cx: 0, cy: 0 }
    const n = pts.length / 2, a = new Float32Array(n * 3)
    let sx = 0, sy = 0
    for (let i = 0; i < n; i++) { a[i * 3] = pts[i * 2] / 100; a[i * 3 + 1] = 0; a[i * 3 + 2] = pts[i * 2 + 1] / 100; sx += pts[i * 2]; sy += pts[i * 2 + 1] }
    g.setAttribute('position', new THREE.BufferAttribute(a, 3))
    return { geo: g, cx: sx / Math.max(1, n), cy: sy / Math.max(1, n) }
  }, [pts])
  const mat = useMemo(() => new THREE.PointsMaterial({ color: new THREE.Color(2.4, 0.55, 2.2), size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }), [])
  useEffect(() => () => { geo.dispose() }, [geo])
  useEffect(() => () => mat.dispose(), [mat])
  useFrame(() => { mat.opacity = 0.7 + 0.25 * Math.sin(U.uTime.value * 4) })
  useEffect(() => {
    if (!on) return
    const el = gl.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3()
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const at = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      return ray.ray.intersectPlane(plane, hit) ? { x: hit.x * 100, y: hit.z * 100 } : null
    }
    let drag: { p: V2; T: AlignT; rot: boolean; piv: V2 } | null = null
    const down = (e: PointerEvent) => {
      const T0 = useRobo.getState().alignT; const p = at(e)
      if (!T0 || !p || e.button !== 0) return
      const mx = T0.mir ? -cx : cx, c = Math.cos(T0.th) * T0.s, s = Math.sin(T0.th) * T0.s
      drag = { p, T: T0, rot: e.shiftKey || e.altKey, piv: { x: T0.tx + c * mx - s * cy, y: T0.ty + s * mx + c * cy } }
      el.setPointerCapture(e.pointerId); e.preventDefault()
    }
    const move = (e: PointerEvent) => {
      if (!drag) return
      const p = at(e); if (!p) return
      const T0 = drag.T
      if (drag.rot) {
        const a0 = Math.atan2(drag.p.y - drag.piv.y, drag.p.x - drag.piv.x), a1 = Math.atan2(p.y - drag.piv.y, p.x - drag.piv.x), da = a1 - a0
        const c = Math.cos(da), s = Math.sin(da), dx = T0.tx - drag.piv.x, dy = T0.ty - drag.piv.y
        useRobo.setState({ alignT: { ...T0, th: T0.th + da, tx: drag.piv.x + c * dx - s * dy, ty: drag.piv.y + s * dx + c * dy } })
      } else useRobo.setState({ alignT: { ...T0, tx: T0.tx + p.x - drag.p.x, ty: T0.ty + p.y - drag.p.y } })
    }
    const up = (e: PointerEvent) => { if (drag) { drag = null; try { el.releasePointerCapture(e.pointerId) } catch { /* schon frei */ } } }
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    el.style.cursor = 'grab'
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.style.cursor = '' }
  }, [on, gl, camera, cx, cy])
  if (!on || !T || !pts) return null
  return (
    <group position={[T.tx / 100, 0.05, T.ty / 100]} rotation-y={-T.th} scale={[T.mir ? -T.s : T.s, 1, T.s]}>
      <points geometry={geo} material={mat} renderOrder={30} frustumCulled={false} />
    </group>
  )
}

function Selection({ sim, U }: { sim: RoboSim; U: Uniforms }) {
  const sel = useRobo((s) => s.sel)
  const parts = useMemo(() => sim.rooms.map((r) => {
    const contour = r.poly.map((p) => new THREE.Vector2(M(p.x), M(p.y)))
    const tris = THREE.ShapeUtils.triangulateShape(contour, [])
    const pos: number[] = []
    for (const t of tris) for (const i of t) pos.push(contour[i].x, 0.014, contour[i].y)
    const fill = new THREE.BufferGeometry(); fill.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    const line = new THREE.BufferGeometry().setFromPoints(contour.map((p) => new THREE.Vector3(p.x, 0.02, p.y)))
    const c = new THREE.Color(r.color)
    return {
      fill, line,
      fillMat: new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(0.5), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
      lineMat: new THREE.LineBasicMaterial({ color: c.clone().multiplyScalar(3.2), transparent: true, opacity: 1, depthWrite: false }),
    }
  }), [sim])
  useEffect(() => () => { for (const p of parts) { p.fill.dispose(); p.line.dispose(); p.fillMat.dispose(); p.lineMat.dispose() } }, [parts])
  useFrame(() => {
    const b = 0.5 + 0.5 * Math.sin(U.uTime.value * 3.2)
    for (const p of parts) { p.fillMat.opacity = 0.2 + 0.18 * b; p.lineMat.opacity = 0.65 + 0.35 * b }
  })
  return (
    <group renderOrder={6}>
      {sel.map((i) => parts[i] && (
        <group key={i}>
          <mesh geometry={parts[i].fill} material={parts[i].fillMat} renderOrder={6} />
          <lineLoop geometry={parts[i].line} material={parts[i].lineMat} renderOrder={6} />
        </group>
      ))}
    </group>
  )
}

function GotoMarker({ U }: { U: Uniforms }) {
  const target = useRobo((s) => s.target)
  const ref = useRef<THREE.Group>(null)
  const mats = useMemo(() => [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.6, 4.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })), [])
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats])
  useFrame(() => {
    const g = ref.current; if (!g) return
    g.children.forEach((c, i) => {
      const k = ((U.uTime.value * 0.7 + i / 3) % 1)
      c.scale.setScalar(0.35 + k * 1.4); mats[i].opacity = (1 - k) * 0.9
    })
  })
  if (!target) return null
  return (
    <group ref={ref} position={[M(target.x), 0.022, M(target.y)]} rotation-x={-Math.PI / 2}>
      {mats.map((m, i) => <mesh key={i} material={m}><ringGeometry args={[0.16, 0.185, 64]} /></mesh>)}
    </group>
  )
}

function Lights({ center }: { center: THREE.Vector3 }) {
  return (
    <>
      <ambientLight intensity={0.3} />
      <hemisphereLight args={['#bcd8ff', '#0a0d16', 0.65]} />
      <directionalLight position={[center.x - 4, 8, center.z + 3]} intensity={2.1} color="#eef5ff" />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.4} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} color="#d6e8ff" />
        <Lightformer form="ring" intensity={3} position={[-5, 2.5, 3]} scale={3} color="#6ff3ff" />
        <Lightformer form="rect" intensity={2} position={[6, 2, -2]} scale={[5, 1.5, 1]} color="#b387ff" />
        <Lightformer form="rect" intensity={1.2} position={[0, 1, 7]} scale={[8, 1, 1]} color="#ffffff" />
      </Environment>
    </>
  )
}

const CA_OFFSET = new THREE.Vector2(0.0009, 0.0007)

function Effects() {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null
  if (q?.has('nofx')) return null
  // Mobil ohne MSAA-Puffer (wie ThreeDView), Desktop 4×; ?ms= überschreibt
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
  const ms = q?.has('ms') ? Number(q.get('ms')) : coarse ? 0 : 4
  return (
    <EffectComposer multisampling={ms} frameBufferType={THREE.HalfFloatType} enableNormalPass={false}>
      <Bloom mipmapBlur intensity={1.15} luminanceThreshold={0.5} luminanceSmoothing={0.32} radius={0.78} />
      {/* Kino-Optik am Rechner: Miniatur-Schärfeband, feiner Farbsaum, Filmkorn */}
      {!coarse ? <TiltShift2 blur={0.07} taper={0.6} start={[0.0, 0.62]} end={[1.0, 0.62]} samples={8} /> : <></>}
      <ToneMapping mode={q?.get('tm') === 'agx' ? ToneMappingMode.AGX : ToneMappingMode.NEUTRAL} />
      {!coarse ? <ChromaticAberration offset={CA_OFFSET} radialModulation modulationOffset={0.45} /> : <></>}
      {!coarse ? <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.28} /> : <></>}
      <Vignette offset={0.22} darkness={0.72} />
    </EffectComposer>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   Die ganze Szene
   ══════════════════════════════════════════════════════════════════════ */
export function RoboScene({ sim, live }: { sim: RoboSim; live: Live }) {
  const res = useMemo(() => makeResources(sim), [sim])
  useEffect(() => () => res.dispose(), [res])
  const ribbon = useMemo(() => buildRibbon(sim), [sim])
  useEffect(() => () => ribbon.dispose(), [ribbon])
  return (
    <>
      <color attach="background" args={['#03050a']} />
      <SimDriver sim={sim} live={live} U={res.U} />
      <CoveragePass ribbon={ribbon} U={res.U} rt={res.coverRT} />
      <WetPass ribbon={ribbon} U={res.U} rt={res.wetRT} />
      <Director sim={sim} live={live} center={res.center} />
      <Lights center={res.center} />
      <Ground center={res.center} span={res.span} U={res.U} />
      <Floors sim={sim} U={res.U} />
      <Carpets sim={sim} U={res.U} />
      <Zones sim={sim} live={live} U={res.U} />
      <Walls sim={sim} U={res.U} />
      <Furniture sim={sim} U={res.U} />
      <PathRibbon ribbon={ribbon} U={res.U} />
      <Dust sim={sim} U={res.U} />
      <Lidar sim={sim} live={live} U={res.U} />
      <Dock sim={sim} live={live} U={res.U} />
      <Robot live={live} U={res.U} />
      {sim.obstacles.map((o, i) => <Obstacle key={i} o={o} live={live} until={Math.max(o.detectT + 240, (sim.rooms[o.room]?.tEnd ?? 0) + 90)} />)}
      <RoomLabels sim={sim} />
      {sim.live && <LivePicker sim={sim} />}
      {sim.live && <Selection sim={sim} U={res.U} />}
      {sim.live && <GotoMarker U={res.U} />}
      {sim.live && <AlignOverlay U={res.U} />}
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} maxPolarAngle={1.32} minDistance={0.6} maxDistance={res.span * 3}
        onStart={() => { const h = useRobo.getState(); if (h.view === 'orbit' && h.director) h.set({ director: false }) }} />
      <Effects />
    </>
  )
}
