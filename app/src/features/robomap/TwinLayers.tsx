/**
 * TwinLayers — die echte Laserkarte im 3D-Grundriss:
 *   ScanCurtain    Laserpunkte als leuchtender Vorhang, gefärbt nach Abweichung vom Plan,
 *                  mit einer Abtastwelle, die von der Station ausläuft
 *   RouteTrail     Fahrspur der letzten (oder laufenden) Fahrt, beim Abspielen wachsend
 *   CoverageFloor  überstrichene Fläche als Bodenschicht
 *   ReplayBot      der Roboter fährt die aufgezeichnete Spur nach
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import type { Line2 } from 'three-stdlib'
import { Robot } from './RoboMapScene'
import { newLive } from './store'
import { JUMP_CM, type HistoryHeat, type ScanRoom, type ScanTwin, type TwinIssue } from './scanTwin'

export interface Replay { playing: boolean; dist: number; speed: number; idx: number; done: boolean }
export const newReplay = (): Replay => ({ playing: false, dist: 0, speed: 20, idx: -1, done: false })
/** Fahrgeschwindigkeit des echten Roboters (cm/s) — Grundlage der Abspielzeit */
export const DRIVE_CM_S = 22

/** Abweichung → Farbe: deckt sich (cyan), weicht ab (bernstein), fehlt im Plan (magenta) */
export const DEV_OK = 12, DEV_FAR = 32
const cOk = new THREE.Color('#58f1ff'), cMid = new THREE.Color('#ffb54a'), cFar = new THREE.Color('#ff4f9a')

const curtainVert = `
attribute vec3 aColor;
varying vec3 vColor;
varying float vH;
varying vec2 vXZ;
void main() {
  vColor = aColor;
  vH = position.y / .11;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
  vXZ = w.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const curtainFrag = `
uniform float uTime;
uniform vec2 uOrigin;
varying vec3 vColor;
varying float vH;
varying vec2 vXZ;
void main() {
  float d = distance(vXZ, uOrigin);
  float r = mod(uTime * 1.6, 13.);
  float q = (d - r) * 4.2;
  float wave = exp(-q * q) * smoothstep(13., 9., r); // q*q statt pow(q, 2.): pow mit negativer Basis ist in GLSL undefiniert
  float a = (.38 + .62 * vH) * (.72 + .5 * wave);
  vec3 c = vColor * (.75 + 1.25 * vH) + wave * vec3(.65, .9, 1.);
  gl_FragColor = vec4(c * a, a);
  #include <colorspace_fragment>
}`

export function ScanCurtain({ twin, origin }: { twin: ScanTwin; origin: { x: number; y: number } | null }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const n = twin.walls.length / 2
  const geo = useMemo(() => {
    const g = new THREE.BoxGeometry(0.032, 0.11, 0.032)
    g.translate(0, 0.055, 0)
    const col = new Float32Array(n * 3), c = new THREE.Color()
    for (let i = 0; i < n; i++) {
      const d = twin.dev[i]
      if (d <= DEV_OK) c.copy(cOk)
      else if (d <= DEV_FAR) c.copy(cOk).lerp(cMid, Math.min(1, (d - DEV_OK) / (DEV_FAR - DEV_OK) * 1.6))
      else c.copy(cFar)
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b
    }
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 3))
    return g
  }, [twin, n])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: curtainVert, fragmentShader: curtainFrag, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, premultipliedAlpha: true,
    uniforms: { uTime: { value: 0 }, uOrigin: { value: new THREE.Vector2(origin ? origin.x / 100 : 0, origin ? origin.y / 100 : 0) } },
  }), [origin])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  useEffect(() => {
    const m = mesh.current; if (!m) return
    const o = new THREE.Object3D()
    for (let i = 0; i < n; i++) {
      o.position.set(twin.walls[i * 2] / 100, 0, twin.walls[i * 2 + 1] / 100)
      o.updateMatrix(); m.setMatrixAt(i, o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }, [twin, n, geo])
  useFrame((_, dt) => { mat.uniforms.uTime.value += Math.min(dt, 0.1) })
  return <instancedMesh ref={mesh} args={[geo, mat, n]} renderOrder={8} frustumCulled={false} />
}

/** Fahrspur; beim Abspielen zeigt sie nur den schon gefahrenen Teil. */
export function RouteTrail({ twin, replay, live }: { twin: ScanTwin; replay: Replay; live: boolean }) {
  const line = useRef<Line2>(null)
  // Einzelsegmente statt Linienzug: Sprünge (Neuorientierung, Datenlücken) nicht als lange Geraden zeichnen
  const { points, colors, upto } = useMemo(() => {
    const P = twin.path, n = P.length
    const pts: THREE.Vector3[] = [], cols: Array<[number, number, number]> = [], upto = new Int32Array(Math.max(1, n))
    const a = new THREE.Color('#6d5cff'), b = new THREE.Color(live ? '#ffffff' : '#56f0ff'), c = new THREE.Color()
    const col = (i: number): [number, number, number] => { c.copy(a).lerp(b, n > 1 ? i / (n - 1) : 1); return [c.r, c.g, c.b] }
    let segs = 0
    for (let i = 1; i < n; i++) {
      const p = P[i - 1], q = P[i]
      if (!twin.transfer[i] && !twin.transfer[i - 1] && Math.hypot(q.x - p.x, q.y - p.y) <= JUMP_CM) {
        pts.push(new THREE.Vector3(p.x / 100, 0.018, p.y / 100), new THREE.Vector3(q.x / 100, 0.018, q.y / 100))
        cols.push(col(i - 1), col(i)); segs++
      }
      upto[i] = segs
    }
    return { points: pts, colors: cols, upto }
  }, [twin, live])
  useFrame(() => {
    const g = line.current?.geometry as (THREE.InstancedBufferGeometry & { instanceCount: number }) | undefined
    if (!g) return
    const all = points.length / 2
    g.instanceCount = replay.idx >= 0 ? upto[Math.max(0, Math.min(upto.length - 1, replay.idx))] : all
  })
  if (points.length < 2) return null
  return <Line ref={line} segments points={points} vertexColors={colors} lineWidth={2.4} transparent opacity={0.95} depthWrite={false} renderOrder={9} />
}

const coverVert = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`
const coverFrag = `
uniform sampler2D uMask;
varying vec2 vUv;
void main() {
  float m = texture2D(uMask, vUv).r;
  if (m < .02) discard;
  float a = .24 * smoothstep(.05, .6, m);
  gl_FragColor = vec4(vec3(.25, .95, .85) * a, a);
  #include <colorspace_fragment>
}`
export function CoverageFloor({ cover, twin, replay, progressive }: { cover: NonNullable<ScanTwin['cover']>; twin?: ScanTwin; replay?: Replay; progressive?: boolean }) {
  const { tex, data, w, h, cx, cz } = useMemo(() => {
    const data = new Uint8Array(cover.w * cover.h * 4)
    const t = new THREE.DataTexture(data, cover.w, cover.h, THREE.RGBAFormat)
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.flipY = false
    const W = (cover.w * cover.cell) / 100, H = (cover.h * cover.cell) / 100
    return { tex: t, data, w: W, h: H, cx: cover.ox / 100 + W / 2, cz: cover.oy / 100 + H / 2 }
  }, [cover])
  // Vollbild der überfahrenen Fläche, oder beim Abspielen wachsend
  const last = useRef(-1)
  useEffect(() => {
    if (progressive) { data.fill(0); last.current = 0 }
    else for (let k = 0; k < cover.mask.length; k++) { data[k * 4] = cover.mask[k] ? 255 : 0; data[k * 4 + 3] = 255 }
    tex.needsUpdate = true
  }, [progressive, cover, data, tex])
  useFrame(() => {
    if (!progressive || !twin || !replay) return
    const to = Math.min(replay.idx, twin.path.length - 1)
    if (to < last.current) { data.fill(0); last.current = 0 }
    if (to <= last.current) return
    const rad = 15 / cover.cell
    const stamp = (x: number, y: number) => {
      const gi = (x - cover.ox) / cover.cell, gj = (y - cover.oy) / cover.cell
      for (let j = Math.floor(gj - rad); j <= Math.ceil(gj + rad); j++) for (let i = Math.floor(gi - rad); i <= Math.ceil(gi + rad); i++) {
        if (i < 0 || j < 0 || i >= cover.w || j >= cover.h) continue
        if ((i + 0.5 - gi) ** 2 + (j + 0.5 - gj) ** 2 <= rad * rad) { const k = (j * cover.w + i) * 4; data[k] = 255; data[k + 3] = 255 }
      }
    }
    for (let i = Math.max(1, last.current); i <= to; i++) {
      if (twin.transfer[i] || twin.transfer[i - 1]) continue
      const a = twin.path[i - 1], b = twin.path[i], L = Math.hypot(b.x - a.x, b.y - a.y)
      if (L > JUMP_CM) { stamp(b.x, b.y); continue }
      const n = Math.max(1, Math.ceil(L / (cover.cell * 0.8)))
      for (let q = 0; q <= n; q++) stamp(a.x + ((b.x - a.x) * q) / n, a.y + ((b.y - a.y) * q) / n)
    }
    last.current = to
    tex.needsUpdate = true
  })
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: coverVert, fragmentShader: coverFrag, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide, uniforms: { uMask: { value: tex } } }), [tex])
  useEffect(() => () => { tex.dispose(); mat.dispose() }, [tex, mat])
  // +90° um x: lokales y (uv.v) zeigt nach Welt-z = Plan-y, Datenzeile j liegt damit bei oy + j·cell
  return <mesh position={[cx, 0.007, cz]} rotation-x={Math.PI / 2} renderOrder={3} material={mat}>
    <planeGeometry args={[w, h]} />
  </mesh>
}

/** Index des Punkts, bis zu dem die Strecke `d` (cm) reicht. */
function at(len: number[], d: number) {
  let lo = 0, hi = len.length - 1
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (len[mid] <= d) lo = mid; else hi = mid - 1 }
  return lo
}

export function ReplayBot({ twin, replay, onEnd }: { twin: ScanTwin; replay: Replay; onEnd: () => void }) {
  const live = useMemo(newLive, [])
  const U = useMemo(() => ({ uTime: { value: 0 } }), [])
  const sweep = useRef<THREE.Group>(null)
  const total = twin.pathLen[twin.pathLen.length - 1] ?? 0
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    live.display += dt; U.uTime.value = live.display
    if (replay.playing && !replay.done) {
      // Sprünge (Neuorientierung, Aufzeichnungslücken) überspringen statt durch Möbel zu gleiten
      // Sprünge und Transferstrecken (ohne Reinigung) in einem Zug überspringen
      let i0 = at(twin.pathLen, replay.dist)
      while (i0 + 1 < twin.path.length) {
        const gap = twin.pathLen[i0 + 1] - twin.pathLen[i0]
        if (gap > JUMP_CM || twin.transfer[i0 + 1] || twin.transfer[i0]) { replay.dist = twin.pathLen[i0 + 1]; i0++ } else break
      }
      replay.dist += dt * DRIVE_CM_S * replay.speed
      if (replay.dist >= total) { replay.dist = total; replay.done = true; replay.playing = false; onEnd() }
    }
    const i = at(twin.pathLen, replay.dist), a = twin.path[i], b = twin.path[Math.min(i + 1, twin.path.length - 1)]
    const segL = twin.pathLen[Math.min(i + 1, twin.pathLen.length - 1)] - twin.pathLen[i]
    const u = segL > 0 ? (replay.dist - twin.pathLen[i]) / segL : 0
    live.st.x = a.x + (b.x - a.x) * u; live.st.y = a.y + (b.y - a.y) * u
    if (segL > 0.5) {
      const want = Math.atan2(b.y - a.y, b.x - a.x)
      const diff = Math.atan2(Math.sin(want - live.heading), Math.cos(want - live.heading))
      live.heading += diff * Math.min(1, dt * 9)
    }
    replay.idx = i + 1
    live.st.phase = replay.done ? 'done' : 'clean'; live.st.kind = 3
    live.lidarA += dt * Math.PI * 2
    if (sweep.current) { sweep.current.position.set(live.st.x / 100, 0.11, live.st.y / 100); sweep.current.rotation.y = -live.lidarA; sweep.current.visible = !replay.done }
  }, -1)
  return <>
    <Robot live={live} U={U} />
    <group ref={sweep}>
      <mesh rotation-x={-Math.PI / 2}><ringGeometry args={[0.05, 1.1, 48, 1, 0, 0.45]} />
        <meshBasicMaterial color="#54e8eb" transparent opacity={0.2} depthWrite={false} side={THREE.DoubleSide} /></mesh>
    </group>
  </>
}

/** Leuchtpunkt über Staubi: Lichtsäule und Bodenpuls, auch hinter Möbeln sichtbar – der Roboter geht in der
 *  Wohnung nie verloren. `at` liefert die Lage in cm (Weltkoordinaten); ohne `at` sitzt er am Ursprung der Gruppe. */
// clamp vor pow: interpolierte uv.y > 1 ergäbe NaN, das Bloom/AO über das ganze Bild verteilen (schwarzes Bild)
export function Beacon({ at, color = '#62f3ff' }: { at?: () => { x: number; y: number }; color?: string }) {
  const g = useRef<THREE.Group>(null), ring = useRef<THREE.Mesh>(null), ringMat = useRef<THREE.MeshBasicMaterial>(null)
  const pillar = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) } },
    vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 uColor; varying float vY; void main(){ gl_FragColor = vec4(uColor, .6 * pow(clamp(1. - vY, 0., 1.), 1.7)); }',
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), [color])
  useEffect(() => () => pillar.dispose(), [pillar])
  useFrame(({ clock }) => {
    if (g.current && at) { const p = at(); g.current.position.set(p.x / 100, 0, p.y / 100) }
    const k = (clock.elapsedTime % 1.8) / 1.8
    if (ring.current) ring.current.scale.setScalar(1 + k * 1.7)
    if (ringMat.current) ringMat.current.opacity = 0.75 * (1 - k)
  })
  return <group ref={g}>
    <mesh position-y={0.5} material={pillar} renderOrder={40}><cylinderGeometry args={[0.028, 0.028, 1, 12, 1, true]} /></mesh>
    <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.03} renderOrder={41}><ringGeometry args={[0.2, 0.232, 56]} />
      <meshBasicMaterial ref={ringMat} color={color} transparent depthWrite={false} depthTest={false} toneMapped={false} /></mesh>
  </group>
}

/** Punkt auf der Spur bei Strecke `d` (cm). */
function posAt(twin: ScanTwin, d: number) {
  const i = at(twin.pathLen, d), a = twin.path[i], b = twin.path[Math.min(i + 1, twin.path.length - 1)]
  const segL = twin.pathLen[Math.min(i + 1, twin.pathLen.length - 1)] - twin.pathLen[i]
  const u = segL > 0 ? Math.min(1, Math.max(0, (d - twin.pathLen[i]) / segL)) : 0
  return { i, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, a, b, segL }
}

/**
 * Laufende Fahrt: Die Cloud liefert Position und Spur nur etwa alle 15 s. LiveBot fährt das jeweils neue Stück
 * gleichmäßig nach – Staubi gleitet durch die Wohnung statt zu springen, mit ungefähr einem Abrufintervall Verzug.
 * Die Spur (RouteTrail mit derselben `replay`) wächst synchron mit.
 */
export function LiveBot({ twin, replay }: { twin: ScanTwin; replay: Replay }) {
  const live = useMemo(newLive, [])
  const U = useMemo(() => ({ uTime: { value: 0 } }), [])
  const sweep = useRef<THREE.Group>(null)
  const seg = useRef({ to: 0, rate: 0, last: 0, gap: 17000, shown: false })
  const total = twin.pathLen[twin.pathLen.length - 1] ?? 0
  useEffect(() => {
    const now = performance.now(), s = seg.current
    if (s.last) s.gap = Math.min(30000, Math.max(5000, now - s.last))
    s.last = now
    if (!s.shown || replay.idx < 0) {
      // Einstieg mitten in der Fahrt: bisherige Spur sofort zeigen, Staubi an der zuletzt gemeldeten Stelle
      replay.dist = total
    } else {
      // Neue Daten: an der gerade gezeigten Stelle weitermachen. Liefert die Cloud nicht dieselbe Spur fort,
      // den nächstgelegenen Punkt der neuen Spur suchen, sonst ans Ende springen.
      const here = replay.dist <= total ? posAt(twin, replay.dist) : null
      if (!here || Math.hypot(here.x - live.st.x, here.y - live.st.y) > 30) {
        let best = -1, bd = 60 * 60
        for (let i = twin.path.length - 1, k = 0; i >= 0 && k < 3000; i--, k++) {
          const p = twin.path[i], d = (p.x - live.st.x) ** 2 + (p.y - live.st.y) ** 2
          if (d < bd) { bd = d; best = i }
        }
        replay.dist = best >= 0 ? twin.pathLen[best] : total
      }
    }
    s.to = total
    s.rate = Math.max(5, (total - replay.dist) / (s.gap / 1000))
  }, [twin, total, replay, live])
  useEffect(() => () => { Object.assign(replay, newReplay()) }, [replay])
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1), s = seg.current
    live.display += dt; U.uTime.value = live.display
    if (replay.dist < s.to) {
      let i0 = at(twin.pathLen, replay.dist)
      while (i0 + 1 < twin.path.length) {
        const gap = twin.pathLen[i0 + 1] - twin.pathLen[i0]
        if (gap > JUMP_CM || twin.transfer[i0 + 1] || twin.transfer[i0]) { replay.dist = twin.pathLen[i0 + 1]; i0++ } else break
      }
      replay.dist = Math.min(s.to, replay.dist + dt * s.rate)
    }
    const p = posAt(twin, Math.min(replay.dist, total))
    live.st.x = p.x; live.st.y = p.y
    if (p.segL > 0.5) {
      const want = Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x)
      const diff = Math.atan2(Math.sin(want - live.heading), Math.cos(want - live.heading))
      live.heading += !s.shown ? diff : diff * Math.min(1, dt * 9)
    }
    s.shown = true
    replay.idx = p.i + 1
    live.st.phase = 'clean'; live.st.kind = 3
    live.lidarA += dt * Math.PI * 1.8
    if (sweep.current) { sweep.current.position.set(live.st.x / 100, 0.11, live.st.y / 100); sweep.current.rotation.y = -live.lidarA }
  }, -1)
  return <>
    <Robot live={live} U={U} />
    <Beacon at={() => live.st} />
    <group ref={sweep}>
      <mesh rotation-x={-Math.PI / 2}><ringGeometry args={[0.05, 0.95, 48, 1, 0, 0.43]} />
        <meshBasicMaterial color="#54e8eb" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} /></mesh>
    </group>
  </>
}

/** Grundriss-Check: Wände und Möbel, durch die der Roboter laut Scan gefahren ist, pulsierend rot. */
const issueVert = `
varying float vY;
void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`
const issueFrag = `
uniform float uTime, uH;
varying float vY;
void main() {
  float p = .55 + .45 * sin(uTime * 3.2);
  float a = (.16 + .34 * smoothstep(0., uH, vY)) * (.6 + .4 * p);
  gl_FragColor = vec4(vec3(1., .25, .42) * a, a);
  #include <colorspace_fragment>
}`
export function IssueMarks({ issues }: { issues: TwinIssue[] }) {
  const { geo, edges, h } = useMemo(() => {
    const pos: number[] = [], line: number[] = []
    const H = 0.45
    const quad = (ax: number, az: number, bx: number, bz: number, h: number) => {
      pos.push(ax, 0, az, bx, 0, bz, bx, h, bz, ax, 0, az, bx, h, bz, ax, h, az)
      line.push(ax, h, az, bx, h, bz)
    }
    for (const it of issues) {
      if (it.kind === 'wall' && it.a && it.b) quad(it.a.x / 100, it.a.y / 100, it.b.x / 100, it.b.y / 100, 0.32)
      if (it.kind === 'furniture' && it.poly) {
        const hh = Math.min(H, it.h ?? H)
        for (let i = 0; i < it.poly.length; i++) { const a = it.poly[i], b = it.poly[(i + 1) % it.poly.length]; quad(a.x / 100, a.y / 100, b.x / 100, b.y / 100, hh) }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(line, 3))
    return { geo: g, edges: e, h: H }
  }, [issues])
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: issueVert, fragmentShader: issueFrag, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, premultipliedAlpha: true, uniforms: { uTime: { value: 0 }, uH: { value: h } } }), [h])
  useEffect(() => () => { geo.dispose(); edges.dispose(); mat.dispose() }, [geo, edges, mat])
  useFrame((_, dt) => { mat.uniforms.uTime.value += Math.min(dt, 0.1) })
  return <group renderOrder={10}>
    <mesh geometry={geo} material={mat} frustumCulled={false} />
    <lineSegments geometry={edges} frustumCulled={false}><lineBasicMaterial color="#ff5c86" transparent opacity={0.9} depthWrite={false} /></lineSegments>
  </group>
}

/** Räume laut Roboterkarte als farbige Flächen über dem Plan. */
const scanColors = ['#ffb36b', '#ff6f91', '#c98bff', '#6fb6ff', '#5ff0b4', '#ffe36b', '#6fe9e9', '#ff9bd2']
export function ScanRooms({ rooms }: { rooms: ScanRoom[] }) {
  const items = useMemo(() => rooms.map((r, i) => {
    const [outer, ...holes] = r.rings
    const shape = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x / 100, -p.y / 100)))
    for (const h of holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x / 100, -p.y / 100))))
    const geo = new THREE.ShapeGeometry(shape)
    const line = new THREE.BufferGeometry().setFromPoints([...outer, outer[0]].map((p) => new THREE.Vector3(p.x / 100, 0.013, p.y / 100)))
    return { id: r.id, geo, line, color: scanColors[i % scanColors.length] }
  }), [rooms])
  useEffect(() => () => { for (const it of items) { it.geo.dispose(); it.line.dispose() } }, [items])
  return <group>
    {items.map((it) => <group key={it.id}>
      <mesh geometry={it.geo} rotation-x={-Math.PI / 2} position-y={0.011} renderOrder={4}>
        <meshBasicMaterial color={it.color} transparent opacity={0.16} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <line>
        <primitive object={it.line} attach="geometry" />
        <lineBasicMaterial color={it.color} transparent opacity={0.85} depthWrite={false} />
      </line>
    </group>)}
  </group>
}

/** Verlauf aller Fahrten als Wärmebild auf dem Boden: oft überfahren = hell. */
const heatFrag = `
uniform sampler2D uMask;
varying vec2 vUv;
uniform float uTime;
void main() {
  vec4 t = texture2D(uMask, vUv);
  float v = t.r, cur = t.g;
  if (v < .01) discard;
  vec3 c = v < .5 ? mix(vec3(.16,.27,.62), vec3(.25,.85,1.), v * 2.) : mix(vec3(.25,.85,1.), vec3(1.), (v - .5) * 2.);
  float a = .2 + .32 * v;
  // Zeitraffer: die gerade gezeigte Fahrt leuchtet mintgrün auf
  float glow = cur * (.86 + .14 * sin(uTime * 5.));
  c = mix(c, vec3(.16, 1., .42), glow);
  a = max(a, .84 * glow);
  gl_FragColor = vec4(c * a, a);
  #include <colorspace_fragment>
}`
export function HeatFloor({ heat, grid, upTo = null }: { heat: HistoryHeat; grid: ScanTwin['grid']; upTo?: number | null }) {
  const { tex, data, w, h, cx, cz } = useMemo(() => {
    const data = new Uint8Array(grid.w * grid.h * 4)
    const t = new THREE.DataTexture(data, grid.w, grid.h, THREE.RGBAFormat)
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter
    const W = (grid.w * grid.cell) / 100, H = (grid.h * grid.cell) / 100
    return { tex: t, data, w: W, h: H, cx: grid.ox / 100 + W / 2, cz: grid.oy / 100 + H / 2 }
  }, [grid])
  // Bis Fahrt upTo aufsummieren (Zeitraffer) oder alle; die Farbskala bleibt die des ganzen Verlaufs
  useEffect(() => {
    const m = Math.max(1, heat.max), n = upTo == null ? null : Math.max(0, Math.min(upTo, heat.masks.length))
    const last = n ? heat.masks[n - 1] : null
    for (let k = 0; k < heat.count.length; k++) {
      let c = heat.count[k]
      if (n != null) { c = 0; for (let q = 0; q < n; q++) c += heat.masks[q][k] }
      data[k * 4] = c ? Math.round(40 + 215 * Math.min(1, c / m)) : 0
      data[k * 4 + 1] = last && last[k] ? 255 : 0
      data[k * 4 + 3] = 255
    }
    tex.needsUpdate = true
  }, [heat, upTo, data, tex])
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: coverVert, fragmentShader: heatFrag, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide, uniforms: { uMask: { value: tex }, uTime: { value: 0 } } }), [tex])
  useFrame(({ clock }) => { mat.uniforms.uTime.value = clock.elapsedTime })
  useEffect(() => () => { tex.dispose(); mat.dispose() }, [tex, mat])
  return <mesh position={[cx, 0.008, cz]} rotation-x={Math.PI / 2} renderOrder={3} material={mat}><planeGeometry args={[w, h]} /></mesh>
}

/** Nie überfahrene, aber erreichbare Flächen: bernsteinfarbene, laufende Schraffur mit Kante. */
const forgotFrag = `
uniform sampler2D uMask;
uniform vec2 uTexel;
uniform float uTime;
varying vec2 vUv;
void main() {
  float v = texture2D(uMask, vUv).r;
  if (v < .5) discard;
  float n = min(min(texture2D(uMask, vUv + vec2(uTexel.x, 0.)).r, texture2D(uMask, vUv - vec2(uTexel.x, 0.)).r),
                min(texture2D(uMask, vUv + vec2(0., uTexel.y)).r, texture2D(uMask, vUv - vec2(0., uTexel.y)).r));
  float edge = 1. - step(.5, n);
  float stripe = step(.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 14. - uTime * .6));
  float pulse = .75 + .25 * sin(uTime * 2.6);
  float a = (.16 + .16 * stripe + .62 * edge) * pulse;
  vec3 c = mix(vec3(1., .62, .2), vec3(1., .86, .55), edge);
  gl_FragColor = vec4(c * a, a);
  #include <colorspace_fragment>
}`
export function ForgottenFloor({ heat, grid }: { heat: HistoryHeat; grid: ScanTwin['grid'] }) {
  const { tex, w, h, cx, cz } = useMemo(() => {
    const data = new Uint8Array(grid.w * grid.h * 4)
    for (let k = 0; k < heat.mask.length; k++) if (heat.mask[k]) { data[k * 4] = 255; data[k * 4 + 3] = 255 }
    const t = new THREE.DataTexture(data, grid.w, grid.h, THREE.RGBAFormat)
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.needsUpdate = true
    const W = (grid.w * grid.cell) / 100, H = (grid.h * grid.cell) / 100
    return { tex: t, w: W, h: H, cx: grid.ox / 100 + W / 2, cz: grid.oy / 100 + H / 2 }
  }, [heat, grid])
  const mat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: coverVert, fragmentShader: forgotFrag, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide,
    uniforms: { uMask: { value: tex }, uTexel: { value: new THREE.Vector2(1 / grid.w, 1 / grid.h) }, uTime: { value: 0 } } }), [tex, grid])
  useFrame(({ clock }) => { mat.uniforms.uTime.value = clock.elapsedTime })
  useEffect(() => () => { tex.dispose(); mat.dispose() }, [tex, mat])
  return <mesh position={[cx, 0.012, cz]} rotation-x={Math.PI / 2} renderOrder={12} material={mat}><planeGeometry args={[w, h]} /></mesh>
}
