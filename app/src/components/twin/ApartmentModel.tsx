import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, Line, RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { ACESFilmicToneMapping, PCFSoftShadowMap } from 'three'
import { PlanCamera, PlanShell, boundaries, planBounds, type PlanView } from '@/features/robomap/ApartmentPlan'
import { Piece, ShadowRig } from '@/features/robomap/FurnitureFocus'
import { inPoly, planDock, type RoboFloor, type V2 } from '@/features/robomap/model'
import type { ScanTwin } from '@/features/robomap/scanTwin'
import type { RobotInsights } from '@/features/robomap/insights'
import type { Floor, PlacedFurniture } from '@/types'

/* Erweiterte 3D-Ansicht (Claude, Runde 15–17): Fahrspur, Abdeckung, Laserscan, Engstellen,
   Raumnamen, Geräte, Zeitraffer echter Fahrten und ein Abendlicht nach Nicos Fotos. */

/** Gespeicherte Fahrt (Tuya-Aufzeichnung). Minuten und m² stammen aus dem Fahrtprotokoll. */
export interface ModelRun { id: string; at: number; count: number; minutes?: number | null; area?: number | null }
export interface ModelDevice { id: string; name: string; room: string; light: boolean; on?: boolean; at?: V2 }

const w = (p: V2, y = 0) => new THREE.Vector3(p.x / 100, y, p.y / 100)
const center = (poly: V2[]) => poly.reduce((v, p) => ({ x: v.x + p.x / poly.length, y: v.y + p.y / poly.length }), { x: 0, y: 0 })
/** Versatz im Möbel-Koordinatensystem (cm) → Grundriss, wie Piece dreht. */
const offset = (item: PlacedFurniture, along: number, across: number): V2 => {
  const r = ((item.rotation ?? 0) * Math.PI) / 180
  return { x: item.position.x + along * Math.cos(r) - across * Math.sin(r), y: item.position.y + along * Math.sin(r) + across * Math.cos(r) }
}
/** Linie als Paare ohne Sprünge (Funkloch/Neuverortung > 50 cm wird nicht gezeichnet); upto[i] = Paare bis Punkt i. */
function pairs(pts: V2[], y: number) {
  const out: THREE.Vector3[] = [], upto = new Int32Array(pts.length)
  for (let i = 1; i < pts.length; i++) {
    if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) <= 50) out.push(w(pts[i - 1], y), w(pts[i], y))
    upto[i] = out.length / 2
  }
  return { out, upto }
}
/** Tuya zeichnet etwa einen Punkt pro Sekunde auf (Fahrt 06.12.2026: 2759 Punkte in 48 min). */
const SEC_PER_POINT = 2880 / 2759

/** Stilisierter Saugroboter (Philips 7000er: schwarz mit Champagner-Streifen), Front zeigt in +x. */
function Bot({ beacon = true }: { beacon?: boolean }) {
  return <group>
    <mesh position={[0, 0.05, 0]} castShadow><cylinderGeometry args={[0.17, 0.17, 0.085, 40]} /><meshStandardMaterial color="#1c1e23" metalness={0.35} roughness={0.35} /></mesh>
    <mesh position={[0, 0.098, 0]}><cylinderGeometry args={[0.165, 0.165, 0.012, 40]} /><meshStandardMaterial color="#2b2e35" metalness={0.5} roughness={0.25} /></mesh>
    <mesh position={[-0.03, 0.12, 0]}><cylinderGeometry args={[0.052, 0.052, 0.035, 24]} /><meshStandardMaterial color="#111214" roughness={0.2} /></mesh>
    <mesh position={[0.08, 0.106, -0.08]} rotation-y={Math.PI / 4}><boxGeometry args={[0.24, 0.004, 0.012]} /><meshStandardMaterial color="#c9b28a" metalness={0.6} roughness={0.3} /></mesh>
    <mesh position={[0.155, 0.05, 0]}><boxGeometry args={[0.03, 0.03, 0.2]} /><meshStandardMaterial color="#4fd7e8" emissive="#167f8c" /></mesh>
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]}><ringGeometry args={[0.19, 0.24, 40]} /><meshBasicMaterial color="#5cecc8" transparent opacity={0.6} depthWrite={false} /></mesh>
    {beacon && <mesh position={[0, 0.55, 0]} renderOrder={10}><cylinderGeometry args={[0.012, 0.012, 0.9, 8]} /><meshBasicMaterial color="#5cecc8" transparent opacity={0.55} depthTest={false} /></mesh>}
    {beacon && <mesh position={[0, 1.02, 0]} renderOrder={10}><sphereGeometry args={[0.05, 16, 12]} /><meshBasicMaterial color="#9ff7e4" depthTest={false} /></mesh>}
  </group>
}

/** Absaugstation wie im Video vom 06.12.: schwarzer Turm mit Champagner-Band und Bodenplatte; Staubi parkt darauf. */
function PhilipsDock({ dock, parked }: { dock: ReturnType<typeof planDock>; parked: boolean }) {
  const yaw = Math.atan2(-dock.n.y, dock.n.x)
  return <group position={[dock.c.x / 100, 0, dock.c.y / 100]} rotation-y={yaw}>
    <RoundedBox args={[0.22, 0.44, 0.32]} radius={0.03} smoothness={3} position={[0.1, 0.235, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#141518" roughness={0.36} metalness={0.25} />
    </RoundedBox>
    <mesh position={[0.1, 0.3, 0]}><boxGeometry args={[0.226, 0.024, 0.326]} /><meshStandardMaterial color="#c9b28a" metalness={0.7} roughness={0.3} /></mesh>
    <mesh position={[0.1, 0.458, 0]}><boxGeometry args={[0.2, 0.012, 0.3]} /><meshStandardMaterial color="#2a2c31" roughness={0.2} metalness={0.35} /></mesh>
    <mesh position={[0.37, 0.008, 0]} receiveShadow><boxGeometry args={[0.38, 0.016, 0.34]} /><meshStandardMaterial color="#1b1c20" roughness={0.6} /></mesh>
    {parked && <group position={[0.4, 0.012, 0]}><Bot beacon={false} /></group>}
  </group>
}

interface RunInfo { heading: Float32Array; area: Float32Array; room: Int8Array; seq: Array<{ room: number; from: number; to: number }> }
/** Fahrtrichtung, überstrichene Fläche (30 cm Bürstenbreite) und Raumfolge je Punkt — einmal pro Fahrt. */
function analyseRun(pts: V2[], rooms: RoboFloor['rooms']): RunInfo {
  const n = pts.length
  const heading = new Float32Array(n), area = new Float32Array(n), room = new Int8Array(n)
  let h = 0
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < Math.min(n, i + 10); j++) {
      const dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y
      if (dx * dx + dy * dy > 4) { h = Math.atan2(-dy, dx); break }
    }
    heading[i] = h
  }
  const C = 5, R = 3
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  x0 -= 30; y0 -= 30
  const W = Math.ceil((x1 - x0 + 30) / C) + 1, H = Math.ceil((y1 - y0 + 30) / C) + 1
  const grid = new Uint8Array(W * H), disc: number[] = []
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= R * R + 0.5) disc.push(dy * W + dx)
  let cells = 0
  const stamp = (x: number, y: number) => {
    const c = Math.round((y - y0) / C) * W + Math.round((x - x0) / C)
    for (const o of disc) { const k = c + o; if (k >= 0 && k < grid.length && !grid[k]) { grid[k] = 1; cells++ } }
  }
  if (n) stamp(pts[0].x, pts[0].y)
  for (let i = 1; i < n; i++) {
    const a = pts[i - 1], b = pts[i], d = Math.hypot(b.x - a.x, b.y - a.y)
    if (d <= 60) { const k = Math.ceil(d / C); for (let s = 1; s <= k; s++) stamp(a.x + ((b.x - a.x) * s) / k, a.y + ((b.y - a.y) * s) / k) }
    else stamp(b.x, b.y)
    area[i] = (cells * C * C) / 10000
  }
  for (let i = 0; i < n; i++) room[i] = rooms.findIndex((r) => r.polygon.length >= 3 && inPoly(pts[i], r.polygon))
  // Raumfolge: Aufenthalte unter ~45 s zählen zum vorherigen Raum
  const raw: RunInfo['seq'] = []
  for (let i = 0; i < n; i++) {
    const r = room[i], last = raw[raw.length - 1]
    if (last && last.room === r) last.to = i; else raw.push({ room: r, from: i, to: i })
  }
  const seq: RunInfo['seq'] = []
  for (const s of raw) {
    const last = seq[seq.length - 1]
    if (s.room < 0 || s.to - s.from < 45) { if (last) last.to = s.to; continue }
    if (last && last.room === s.room) last.to = s.to; else seq.push({ ...s })
  }
  return { heading, area, room, seq }
}

/** Zeitraffer einer echten Fahrt: Staubi fährt die aufgezeichnete Route im Takt der Aufzeichnung ab. */
function Replay({ pts, info, playing, duration, seek, onProgress }: { pts: V2[]; info: RunInfo; playing: boolean; duration: number; seek: { v: number; n: number }; onProgress: (t: number, i: number) => void }) {
  const n = pts.length
  const seg = useMemo(() => pairs(pts, 0.03), [pts])
  const trail = useRef<{ geometry: { instanceCount: number } } | null>(null)
  const bot = useRef<THREE.Group>(null)
  const t = useRef(0), last = useRef(0), yaw = useRef(info.heading[0] ?? 0)
  const invalidate = useThree((st) => st.invalidate)
  useEffect(() => { t.current = seek.v; yaw.current = info.heading[Math.floor(seek.v * (n - 1))] ?? 0; invalidate() }, [seek, invalidate, info, n])
  useEffect(() => { invalidate() }, [playing, invalidate])
  useFrame((_, dt) => {
    if (playing) t.current = Math.min(1, t.current + Math.min(dt, 0.1) / duration)
    const s = t.current * (n - 1), i = Math.min(Math.floor(s), n - 1), f = s - i
    const a = pts[i], b = pts[Math.min(i + 1, n - 1)]
    const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f
    let d = info.heading[i] - yaw.current
    d = Math.atan2(Math.sin(d), Math.cos(d))
    yaw.current += playing ? d * Math.min(1, dt * 10) : d
    if (bot.current) { bot.current.position.set(x / 100, 0, y / 100); bot.current.rotation.y = yaw.current }
    if (trail.current) trail.current.geometry.instanceCount = seg.upto[i]
    const now = performance.now()
    if (now - last.current > 120 || !playing) { last.current = now; onProgress(t.current, i) }
    if (playing && t.current < 1) invalidate()
  })
  return <>
    {seg.out.length > 1 && <Line ref={trail as never} points={seg.out} segments color="#5cecc8" lineWidth={9} transparent opacity={0.5} depthWrite={false} renderOrder={9} />}
    <group ref={bot}><Bot /></group>
  </>
}

function Coverage({ cover, dim }: { cover: NonNullable<ScanTwin['cover']>; dim?: boolean }) {
  const texture = useMemo(() => {
    const { w: W, h: H, mask } = cover
    const data = new Uint8Array(W * H * 4)
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const src = j * W + i, dst = ((H - 1 - j) * W + i) * 4
      if (!mask[src]) continue
      data[dst] = 90; data[dst + 1] = 236; data[dst + 2] = 205; data[dst + 3] = 120
    }
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat)
    t.magFilter = THREE.LinearFilter; t.needsUpdate = true
    return t
  }, [cover])
  useEffect(() => () => texture.dispose(), [texture])
  const W = cover.w * cover.cell / 100, H = cover.h * cover.cell / 100
  return <mesh rotation-x={-Math.PI / 2} position={[cover.ox / 100 + W / 2, 0.018, cover.oy / 100 + H / 2]} renderOrder={8}>
    <planeGeometry args={[W, H]} /><meshBasicMaterial map={texture} transparent opacity={dim ? 0.3 : 1} depthWrite={false} />
  </mesh>
}

function Scan({ walls }: { walls: Float32Array }) {
  const geo = useMemo(() => {
    const n = walls.length / 2, pos = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { pos[i * 3] = walls[i * 2] / 100; pos[i * 3 + 1] = 0.22; pos[i * 3 + 2] = walls[i * 2 + 1] / 100 }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); return g
  }, [walls])
  useEffect(() => () => geo.dispose(), [geo])
  return <points geometry={geo}><pointsMaterial color="#6ff3ff" size={0.045} sizeAttenuation transparent opacity={0.85} /></points>
}

function Label({ at, title, sub, tone = 'room' }: { at: THREE.Vector3; title: string; sub?: string; tone?: 'room' | 'device' | 'warn' | 'robot' }) {
  return <Html position={at} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
    <div className={'oh-tag oh-tag-' + tone}><b>{title}</b>{sub && <small>{sub}</small>}</div>
  </Html>
}

/** Weicher Lichthof (für das TV-Hintergrundlicht). */
function useGlowTexture() {
  const tex = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 128
    const g = c.getContext('2d')!, grad = g.createRadialGradient(64, 64, 6, 64, 64, 64)
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.45, 'rgba(255,255,255,.45)'); grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128)
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
  }, [])
  useEffect(() => () => tex.dispose(), [tex])
  return tex
}

/** Lichtquellen so, wie sie auf Nicos Fotos leuchten (Runde 17): lila Stehleuchte, pinke Nachttischlampen,
 *  kühles TV-Hintergrundlicht, warmes Licht unter den Oberschränken, Lichterzweige, LED unter dem Schuhregal, Aquarium. */
export const PHOTO_LIGHT_IDS = ['stehlampe', 'nachttisch-1', 'nachttisch-2', 'tv-lowboard', 'kuechenzeile', 'lichtzweige', 'schuhbank']
function PhotoLights({ floor }: { floor: RoboFloor }) {
  const glow = useGlowTexture()
  const items = floor.furniture.filter((f) => !f.hidden)
  const bed = floor.rooms.find((r) => r.id === 'schlafen' || /schlaf/i.test(r.name))
  return <>
    {items.map((f) => {
      const p = f.position, [sw = 60, sd = 60] = f.size ?? []
      const rot = -((f.rotation ?? 0) * Math.PI) / 180
      if (f.furnitureId === 'stehlampe') return <group key={f.id}>
        <pointLight position={[p.x / 100, 1.45, p.y / 100]} color="#9d4dff" intensity={3.4} distance={6} decay={1.5} />
        <mesh position={[p.x / 100, 1.44, p.y / 100]}><cylinderGeometry args={[0.145, 0.15, 0.19, 24]} /><meshBasicMaterial color="#c99dff" transparent opacity={0.9} /></mesh>
      </group>
      if (/^nachttisch-/.test(f.furnitureId)) return <group key={f.id}>
        <pointLight position={[p.x / 100, 0.78, p.y / 100]} color="#ff3d9a" intensity={1.8} distance={3.4} decay={1.5} />
        <mesh position={[p.x / 100, 0.66, p.y / 100]}><sphereGeometry args={[0.065, 16, 12]} /><meshBasicMaterial color="#ff8cc4" /></mesh>
      </group>
      if (f.furnitureId === 'tv-lowboard') {
        const screenW = (sw / 100) * 0.72, screenH = (screenW * 9) / 16, back = offset(f, 0, sd / 2 - 2)
        return <group key={f.id}>
          <mesh position={[back.x / 100, 1.36, back.y / 100]} rotation-y={rot} renderOrder={6}>
            <planeGeometry args={[screenW + 1.1, screenH + 0.9]} />
            <meshBasicMaterial map={glow} color="#cfe6ff" transparent opacity={0.85} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <pointLight position={[back.x / 100, 1.36, back.y / 100 - 0.25 * Math.cos(rot)]} color="#d6ebff" intensity={2.4} distance={3.6} decay={1.4} />
        </group>
      }
      if (f.furnitureId === 'kuechenzeile') {
        const long = Math.max(sw, sd) / 100, alongY = sd > sw
        const u: V2 = alongY ? { x: 0, y: 1 } : { x: 1, y: 0 }
        return <group key={f.id}>
          <mesh position={[p.x / 100, 1.43, p.y / 100]} rotation-y={(alongY ? Math.PI / 2 : 0) + rot}><boxGeometry args={[long - 0.3, 0.012, 0.03]} /><meshBasicMaterial color="#ffd9a0" /></mesh>
          {[-0.33, 0, 0.33].map((k) => <pointLight key={k} position={[(p.x + u.x * k * long * 100 + (alongY ? 12 : 0)) / 100, 1.32, (p.y + u.y * k * long * 100 + (alongY ? 0 : 12)) / 100]} color="#ffc27a" intensity={1.1} distance={2.3} decay={1.6} />)}
        </group>
      }
      if (f.furnitureId === 'lichtzweige') return <pointLight key={f.id} position={[p.x / 100, 1.05, p.y / 100]} color="#ffb45e" intensity={1.6} distance={3} decay={1.5} />
      if (f.furnitureId === 'schuhbank') return <group key={f.id}>
        <mesh position={[p.x / 100, 0.025, p.y / 100]} rotation-y={rot}><boxGeometry args={[sw / 100 - 0.1, 0.012, 0.02]} /><meshBasicMaterial color="#eef7ff" /></mesh>
        <pointLight position={[p.x / 100, 0.09, p.y / 100]} color="#e3f1ff" intensity={0.8} distance={1.5} decay={1.6} />
      </group>
      if (f.topAccessory === 'aquarium') return <pointLight key={f.id} position={[p.x / 100, 2.05, p.y / 100]} color="#a8ffe0" intensity={1.2} distance={2.6} decay={1.5} />
      return null
    })}
    {bed && <pointLight position={[center(bed.polygon).x / 100, 2.3, center(bed.polygon).y / 100]} color="#6b3cff" intensity={1.7} distance={6.5} decay={1.4} />}
  </>
}

/** Pflanzensäule aus schwarzem Metall (wie neben der Stehleuchte). */
function PlantStand({ at, h, item }: { at: V2; h: number; item: PlacedFurniture }) {
  const leg = 0.012, s = 0.24
  return <group position={[at.x / 100, 0, at.y / 100]}>
    {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => <mesh key={a + ':' + b} position={[(a * s) / 2, h / 2, (b * s) / 2]} castShadow><boxGeometry args={[leg, h, leg]} /><meshStandardMaterial color="#17181b" metalness={0.5} roughness={0.45} /></mesh>)}
    <mesh position={[0, h, 0]} castShadow><boxGeometry args={[s + 0.02, 0.012, s + 0.02]} /><meshStandardMaterial color="#17181b" metalness={0.5} roughness={0.45} /></mesh>
    <mesh position={[0, h * 0.35, 0]}><boxGeometry args={[s, 0.008, s]} /><meshStandardMaterial color="#17181b" metalness={0.5} roughness={0.45} /></mesh>
    <group position={[-at.x / 100, h + 0.006, -at.y / 100]}><Piece item={item} /></group>
  </group>
}

/** Details aus den Fotos vom 06.12.: Pflanzensäulen an der Stehleuchte, Pflanzen auf dem Lowboard, Garderobe über dem Schuhregal. */
function PhotoDetails({ floor }: { floor: RoboFloor }) {
  const items = floor.furniture.filter((f) => !f.hidden)
  const lamp = items.find((f) => f.furnitureId === 'stehlampe')
  const board = items.find((f) => f.furnitureId === 'tv-lowboard')
  const shoes = items.find((f) => f.furnitureId === 'schuhbank')
  const fake = (id: string, furnitureId: string, at: V2, size: [number, number], rotation = 0): PlacedFurniture => ({ id: 'foto-' + id, furnitureId, position: at, size, rotation })
  const stands = lamp ? [{ at: { x: lamp.position.x + 12, y: lamp.position.y + 65 }, h: 0.72 }, { at: { x: lamp.position.x + 12, y: lamp.position.y + 122 }, h: 0.95 }] : []
  return <>
    {stands.map((s, i) => <PlantStand key={i} at={s.at} h={s.h} item={fake('saeule-' + i, i ? 'plant-tall' : 'plant', s.at, [26, 26])} />)}
    {board && [-1, 1].map((side) => {
      const at = offset(board, side * ((board.size?.[0] ?? 240) / 2 - 26), -3)
      return <group key={side} position-y={0.49}><Piece item={fake('lowboard-' + side, 'plant', at, [24, 24])} /></group>
    })}
    {shoes && <Piece item={fake('garderobe', 'coat-rail', offset(shoes, 0, (shoes.size?.[1] ?? 31) / 2 - 3), [(shoes.size?.[0] ?? 104) - 6, 6], (shoes.rotation ?? 0) + 180)} />}
  </>
}

const clock = (sec: number) => new Date(sec * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

export default function ApartmentModel({ floor, twin, ins, devices = [], robot, runs = [], loadRun, liveEst = null }: { floor: Floor; twin?: ScanTwin | null; ins?: RobotInsights | null; devices?: ModelDevice[]; robot?: { p: V2; label: string } | null; runs?: ModelRun[]; loadRun?: (id: string) => Promise<V2[]>; liveEst?: { area: number | null; minutes: number | null } | null }) {
  const F = floor as RoboFloor
  const bounds = useMemo(() => planBounds(F), [F])
  const zones = useMemo(() => boundaries(F), [F])
  const dock = useMemo(() => (F.robo?.dock ? planDock(F.robo.dock) : null), [F])
  const [reset, setReset] = useState(0)
  const [view, setView] = useState<PlanView>('orbit')
  const [layers, setLayers] = useState({ path: true, cover: true, scan: false, names: true, devices: true, robot: true, details: true, evening: false })
  const toggle = (k: keyof typeof layers) => setLayers((l) => ({ ...l, [k]: !l[k] }))
  const path = useMemo(() => pairs(twin?.path ?? [], 0.04).out, [twin])
  const cov = useMemo(() => new Map((ins?.rooms ?? []).map((r) => [r.id, r.covered])), [ins])
  const roomAt = useMemo(() => new Map(F.rooms.map((r) => [r.id, w(center(r.polygon), 1.05)])), [F])
  // Gerätelichter nur dort, wo das Foto-Licht nicht schon leuchtet
  const anchors = useMemo(() => F.furniture.filter((f) => PHOTO_LIGHT_IDS.includes(f.furnitureId)).map((f) => f.position), [F])
  const lights = devices.filter((d) => d.light && !(d.at && anchors.some((a) => Math.hypot(a.x - d.at!.x, a.y - d.at!.y) < 40)))
  // Zeitraffer
  const [run, setRun] = useState<{ id: string; at: number; pts: V2[]; info: RunInfo; minutes: number; area: number | null } | null>(null)
  const [runBusy, setRunBusy] = useState(''), [runErr, setRunErr] = useState('')
  const [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(60)
  const [seek, setSeek] = useState({ v: 0, n: 0 }), [prog, setProg] = useState({ t: 0, i: 0 })
  const onProgress = useCallback((t: number, i: number) => {
    setProg((p) => (p.i === i && Math.abs(p.t - t) < 0.002 ? p : { t, i }))
    if (t >= 1) setPlaying(false)
  }, [])
  async function startRun(id: string) {
    if (!loadRun) return
    setRunBusy(id); setRunErr('')
    try {
      let pts = await loadRun(id)
      let k = 0
      while (k < pts.length - 2 && Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y) > 50) k++
      pts = pts.slice(k)
      if (pts.length < 2) throw Error()
      const meta = runs.find((r) => r.id === id)!
      const minutes = meta.minutes && meta.minutes > 0 ? meta.minutes : ((pts.length - 1) * SEC_PER_POINT) / 60
      setRun({ id, at: meta.at, pts, info: analyseRun(pts, F.rooms), minutes, area: meta.area && meta.area > 0 ? meta.area : null })
      setSeek({ v: 0, n: Date.now() }); setPlaying(true)
      setLayers((l) => ({ ...l, path: false, cover: false }))
    } catch { setRunErr('Diese Fahrt konnte nicht geladen werden. Läuft dein Mac mit der Bridge?') }
    finally { setRunBusy('') }
  }
  // Runde 18: Live-Schätzung. Während einer Fahrt liefert Tuya keine Position, aber gereinigte
  // Fläche und Fahrzeit. Staubi fährt im Smart-Modus jedes Mal ähnlich — also wird er auf der
  // letzten passenden Fahrt an die Stelle gesetzt, an der damals dieselbe Fläche erreicht war.
  const [estimate, setEstimate] = useState(false)
  useEffect(() => {
    if (!liveEst) { if (estimate) { setEstimate(false); setRun(null); setLayers((l) => ({ ...l, path: true, cover: true })) } return }
    if (!run && runs.length && !runBusy) {
      const ref = [...runs].sort((a, b) => b.at - a.at)[0]
      setEstimate(true)
      void startRun(ref.id).then(() => setPlaying(false))
      return
    }
    if (!run || !estimate) return
    const n = run.pts.length, rawTotal = run.info.area[n - 1] || 1
    let v = 0
    if (liveEst.area != null && liveEst.area > 0) {
      const target = run.area ? liveEst.area * (rawTotal / run.area) : liveEst.area
      let k = 0
      while (k < n - 1 && (run.info.area[k] ?? 0) < target) k++
      v = k / (n - 1)
    } else if (liveEst.minutes != null && run.minutes > 0) v = liveEst.minutes / run.minutes
    setPlaying(false)
    setSeek({ v: Math.max(0, Math.min(0.98, v)), n: Date.now() })
  }, [liveEst, run, runs, estimate]) // eslint-disable-line react-hooks/exhaustive-deps

  // Runde 18: Neue Fahrt erkannt (Staubi zurück an der Station) → Zeitraffer startet von selbst.
  // Die erste Liste ist nur die Ausgangslage, sie spielt nichts ab.
  const knownRuns = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!runs.length) return
    if (!knownRuns.current) { knownRuns.current = new Set(runs.map((r) => r.id)); return }
    const fresh = runs.filter((r) => !knownRuns.current!.has(r.id)).sort((a, b) => b.at - a.at)[0]
    runs.forEach((r) => knownRuns.current!.add(r.id))
    if (fresh) void startRun(fresh.id)
  }, [runs]) // eslint-disable-line react-hooks/exhaustive-deps
  // Anzeige wie in der Philips-App: Uhrzeit, Fahrzeit, gereinigte Fläche, aktueller Raum
  const hud = useMemo(() => {
    if (!run) return null
    const n = run.pts.length, i = Math.min(prog.i, n - 1), total = run.minutes * 60
    const elapsed = (i / (n - 1)) * total, start = run.at - total
    const raw = run.info.area[n - 1] || 1, scale = run.area ? run.area / raw : 1
    const m2 = run.info.area[i] * scale
    const r = run.info.room[i]
    const active = run.info.seq.findIndex((s) => i >= s.from && i <= s.to)
    return { time: clock(start + elapsed), min: Math.floor(elapsed / 60), total: Math.round(run.minutes), m2, exact: !!run.area, room: r >= 0 ? F.rooms[r].name : '', active, factor: Math.round(total / speed) }
  }, [run, prog.i, speed, F])
  return <>
    <div className="oh-model oh-model-xl" aria-label="Drehbares Wohnungsmodell">
      <Canvas frameloop="demand" orthographic shadows={{ type: PCFSoftShadowMap }}
        dpr={[1, matchMedia('(pointer:coarse)').matches ? 1.4 : 1.8]}
        camera={{ position: [8, 12, 10], near: .01, far: 250 }} gl={{ antialias: true, toneMapping: ACESFilmicToneMapping }}
        fallback={<p>Für das 3D-Modell benötigt dieser Browser WebGL. Der Grundriss ist in 2D verfügbar.</p>}>
        <color attach="background" args={[layers.evening ? '#07090f' : '#18232b']} />
        <hemisphereLight args={['#fff3df', '#8c9daa', layers.evening ? 0.22 : 1.45]} />
        <directionalLight position={[-5, 7, -4]} color="#c7def2" intensity={layers.evening ? 0.08 : 0.75} />
        <PlanShell floor={F} materials roomColors={false} zones={zones} doorOpen={false} onDoor={() => {}} />
        {F.furniture.filter((f) => !f.hidden).map((item) => <Piece key={item.id} item={item} />)}
        {layers.details && <PhotoDetails floor={F} />}
        {dock && <PhilipsDock dock={dock} parked={!run} />}
        {layers.cover && twin?.cover && <Coverage cover={twin.cover} dim={layers.evening} />}
        {layers.path && path.length > 1 && <Line points={path} segments color="#ffffff" lineWidth={2.2} transparent opacity={layers.evening ? 0.3 : 0.75} />}
        {layers.scan && twin && <Scan walls={twin.walls} />}
        {layers.path && ins && ins.route.length > 1 && <Line points={[...(dock ? [w(dock.robot, 0.06)] : []), ...ins.route.map((s) => w(s.c, 0.06))]} color="#7ce0d0" lineWidth={3.5} />}
        {(ins?.pinches ?? []).map((p, i) => <mesh key={i} position={w(p.c, 0.35)}><coneGeometry args={[0.09, 0.26, 16]} /><meshStandardMaterial color={p.blocked ? '#e0485a' : '#f0a33c'} emissive={p.blocked ? '#7a0f1c' : '#6b3a00'} /></mesh>)}
        {layers.evening && <PhotoLights floor={F} />}
        {layers.evening && lights.map((d) => { const at = d.at ? w(d.at, 1.6) : roomAt.get(d.room); return at ? <group key={d.id}>
          <pointLight position={[at.x, d.at ? 1.4 : 2.1, at.z]} color="#ffb36b" intensity={2.4} distance={5.5} decay={1.6} />
          {d.at && <mesh position={[at.x, 1.4, at.z]}><sphereGeometry args={[0.07, 16, 12]} /><meshBasicMaterial color="#ffd7a8" /></mesh>}
        </group> : null })}
        {layers.names && F.rooms.filter((r) => r.polygon.length >= 3).map((r) => { const c = cov.get(r.id); return <Label key={r.id} at={roomAt.get(r.id)!} title={r.name} sub={c != null ? Math.round(c * 100) + ' % erreicht' : undefined} /> })}
        {layers.devices && devices.map((d, i) => { const at = d.at ? w(d.at, 1.25) : roomAt.get(d.room)?.clone().add(new THREE.Vector3(0, -0.45 - (i % 3) * 0.28, 0)); return at ? <Label key={d.id} at={at} title={d.name} tone="device" sub={d.on === undefined ? undefined : d.on ? 'an' : 'aus'} /> : null })}
        {(ins?.pinches ?? []).filter((p) => p.blocked).map((p, i) => <Label key={'p' + i} at={w(p.c, 0.7)} title={p.width + ' cm'} sub="zu eng für Staubi" tone="warn" />)}
        {layers.robot && robot && <group position={w(robot.p, 0.05)}>
          <mesh rotation-x={-Math.PI / 2}><ringGeometry args={[0.1, 0.16, 28]} /><meshBasicMaterial color="#148fa2" transparent opacity={0.85} /></mesh>
          <mesh position={[0, 0.07, 0]}><sphereGeometry args={[0.07, 16, 12]} /><meshStandardMaterial color="#148fa2" emissive="#0b4650" /></mesh>
        </group>}
        {layers.robot && robot && <Label at={w(robot.p, 0.45)} title="Staubi" sub={robot.label} tone="robot" />}
        {run && <Replay key={run.id} pts={run.pts} info={run.info} playing={playing} duration={speed} seek={seek} onProgress={onProgress} />}
        <ShadowRig bounds={bounds} on={!layers.evening} />
        <PlanCamera bounds={bounds} view={view} reset={reset} />
      </Canvas>
    </div>
    <div className="oh-layer-row" role="group" aria-label="Ebenen im 3D-Modell">
      <button aria-pressed={view === 'top'} onClick={() => { setView(view === 'top' ? 'orbit' : 'top'); setReset((r) => r + 1) }}>{view === 'top' ? 'Schrägansicht' : 'Draufsicht'}</button>
      {twin && <button aria-pressed={layers.path} onClick={() => toggle('path')}>Fahrspur &amp; Route</button>}
      {twin?.cover && <button aria-pressed={layers.cover} onClick={() => toggle('cover')}>Abdeckung</button>}
      {twin && <button aria-pressed={layers.scan} onClick={() => toggle('scan')}>Laserscan</button>}
      <button aria-pressed={layers.names} onClick={() => toggle('names')}>Raumnamen</button>
      {devices.length > 0 && <button aria-pressed={layers.devices} onClick={() => toggle('devices')}>Geräte</button>}
      <button aria-pressed={layers.details} onClick={() => toggle('details')}>Details aus Fotos</button>
      {robot && <button aria-pressed={layers.robot} onClick={() => toggle('robot')}>Staubi live</button>}
      <button aria-pressed={layers.evening} onClick={() => toggle('evening')}>Abendlicht</button>
      <button onClick={() => setReset((r) => r + 1)}>Ansicht zentrieren</button>
    </div>
    {(runs.length > 0 || run) && <div className="oh-replay">
      {estimate && liveEst
        ? <div className="oh-replay-head"><b>Fährt gerade · Live-Schätzung</b><small>{liveEst.area ?? 0} m² · {liveEst.minutes ?? 0} min — Position geschätzt nach der Fahrt vom {run ? new Date(run.at * 1000).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '…'}. Tuya liefert für diesen Roboter keine Live-Position.</small></div>
        : <div className="oh-replay-head"><b>Zeitraffer</b><small>Staubis echte Fahrt aus der Tuya-Aufzeichnung, im Takt der Aufzeichnung (etwa ein Punkt pro Sekunde)</small></div>}
      {run && hud ? <>
        <div className="oh-replay-hud" aria-live="off">
          <span><b>{hud.time}</b><small>Uhr</small></span>
          <span><b>{hud.min}</b><small>von {hud.total} min</small></span>
          <span><b>{hud.exact ? Math.round(hud.m2) : hud.m2.toFixed(1)}</b><small>{hud.exact ? 'm² gereinigt' : 'm² überfahren (≈)'}</small></span>
          <span><b>{hud.room || '–'}</b><small>jetzt</small></span>
        </div>
        <div className="oh-replay-bar">
          <button onClick={() => { if (prog.t >= 1) setSeek({ v: 0, n: Date.now() }); setPlaying(!playing) }}>{playing ? 'Pause' : prog.t >= 1 ? 'Nochmal' : 'Abspielen'}</button>
          <input type="range" min={0} max={1000} value={Math.round(prog.t * 1000)} aria-label="Position in der Fahrt" onChange={(e) => { setPlaying(false); setSeek({ v: +e.target.value / 1000, n: Date.now() }) }} />
          <select value={speed} aria-label="Dauer des Zeitraffers" onChange={(e) => setSpeed(+e.target.value)}>
            <option value={30}>30 s</option><option value={60}>1 min</option><option value={120}>2 min</option><option value={300}>5 min</option>
          </select>
          <button onClick={() => { setRun(null); setPlaying(false); setLayers((l) => ({ ...l, path: true, cover: true })) }}>Beenden</button>
        </div>
        {run.info.seq.length > 1 && <div className="oh-replay-seq" role="group" aria-label="Raumfolge der Fahrt">{run.info.seq.map((s, k) => <button key={k} aria-pressed={k === hud.active}
          onClick={() => { setPlaying(false); setSeek({ v: s.from / (run.pts.length - 1), n: Date.now() }) }}>{k + 1}. {F.rooms[s.room].name}</button>)}</div>}
        <p>{new Date(run.at * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })} · Ende {clock(run.at)} Uhr · {hud.factor}× schneller</p>
      </> : <div className="oh-replay-list">{runs.map((r) => <button key={r.id} disabled={!!runBusy} onClick={() => void startRun(r.id)}>
        {runBusy === r.id ? 'Lädt …' : new Date(r.at * 1000).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
        <small>{r.minutes ? r.minutes + ' min' : r.count + ' Wegpunkte'}{r.area ? ' · ' + r.area + ' m²' : ''}</small></button>)}</div>}
      {runErr && <p role="status">{runErr}</p>}
    </div>}
  </>
}
