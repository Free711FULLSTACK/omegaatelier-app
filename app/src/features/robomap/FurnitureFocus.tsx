import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Line, MeshReflectorMaterial } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Box, Map as MapIcon, Maximize, Expand, Shrink, Tag, Layers3, Radio, ScanLine, House, DoorOpen, Palette } from 'lucide-react'
import { annotations, boundaries, planBounds, LabelLayer, PlanCamera, PlanShell, PlanStation, ProjectLabels, type PlanView } from './ApartmentPlan'
import * as THREE from 'three'
import { FurnitureMesh } from '@/components/3d/ThreeDView'
import type { PlacedFurniture } from '@/types'
import { Robot } from './RoboMapScene'
import { newLive } from './store'
import { STATE_DE, levelDe, type HrCaps, type HrState } from './homerun'
import { planDock, type RoboFloor, type V2 } from './model'
import { scanBlobs, type HistoryHeat, type ScanTwin } from './scanTwin'
import type { HrRun } from './homerun'
import { Beacon, CoverageFloor, DRIVE_CM_S, ForgottenFloor, HeatFloor, IssueMarks, LiveBot, newReplay, ReplayBot, RouteTrail, ScanCurtain, ScanRooms } from './TwinLayers'
import { TwinPanel, type TwinTab } from './TwinPanel'
import { EffectComposer, Bloom, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'

const catalog: Record<string, string> = {
  ecksofa: 'sofa-corner', couchtisch: 'table-coffee', esstisch: 'table-dining-4',
  kuechenzeile: 'kitchen-row',
  kommode: 'dresser', schuhbank: 'shoe-bench', lichtzweige: 'branch-lights',
  waschbecken: 'sink-bath', wc: 'toilet', dusche: 'shower',
}
type CarpetShape = { kind?: string; tint?: string; contour?: V2[] }

export const Piece = memo(function Piece({ item }: { item: PlacedFurniture }) {
  const id = item.furnitureId
  const shape = (item as PlacedFurniture & {mapShape?: CarpetShape}).mapShape
  const rug = useMemo(() => {
    if (shape?.kind !== 'carpet' || !shape.contour?.length) return null
    return new THREE.Shape(shape.contour.map(p => new THREE.Vector2(p.x / 100, -p.y / 100)))
  }, [shape])
  let [w, d] = item.size ?? [60, 60]
  let rotation = (item.rotation ?? 0) * Math.PI / 180
  if (id === 'kuechenzeile' && d > w) { [w, d] = [d, w]; rotation += Math.PI / 2 }
  const model = catalog[id] ?? (/^nachttisch-/.test(id) ? 'nightstand' : id)
  return <group position={[item.position.x / 100, 0, item.position.y / 100]} rotation-y={-rotation}>
    {rug ? <mesh rotation-x={-Math.PI / 2} position-y={0.003}>
      <shapeGeometry args={[rug]} /><meshStandardMaterial color={shape?.tint ?? '#c2b9ad'} side={THREE.DoubleSide} />
    </mesh> : id === 'stehlampe' || id === 'wc-buerste' ?
      <group>
        <mesh position-y={0.016}><cylinderGeometry args={[w/220, w/210, .032, 16]} /><meshStandardMaterial color="#4c5059" /></mesh>
        <mesh position-y={id === 'stehlampe' ? .7 : .18}><cylinderGeometry args={[.012,.014,id === 'stehlampe' ? 1.4 : .36,12]} /><meshStandardMaterial color="#626770" /></mesh>
        <mesh position-y={id === 'stehlampe' ? 1.44 : .09}><cylinderGeometry args={[w/250,w/210,.18,16]} /><meshStandardMaterial color={id === 'stehlampe' ? '#e9ddcb' : '#3d434d'} /></mesh>
      </group> : <FurnitureMesh furnitureId={model} w={w} h={d} item={item} />}
  </group>
})

function Dustin({ state, position }: {state: HrState | null; position?: V2}) {
  const live = useMemo(newLive, [])
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), [])
  const sweep = useRef<THREE.Group>(null)
  const moving = state?.state === 'cleaning' || state?.state === 'returning'
  useFrame((_, dt) => {
    live.display += dt
    live.st.phase = state?.state === 'cleaning' ? 'clean' : state?.state === 'returning' ? 'return' : state?.state === 'charging' ? 'charge' : 'done'
    live.st.kind = state?.state === 'cleaning' ? 3 : 0
    uniforms.uTime.value = live.display
    if (moving) live.lidarA += Math.min(dt, .1) * Math.PI * 1.8
    if (sweep.current) sweep.current.rotation.y = -live.lidarA
  }, -1)
  return <group position={[position ? position.x / 100 : 0, 0, position ? position.y / 100 : 0]}>
    <Robot live={live} U={uniforms} />
    {position && <Beacon color={moving ? '#62f3ff' : state?.state === 'charging' || state?.state === 'docked' ? '#3ddc84' : '#9fb3c8'} />}
    {moving && <group ref={sweep} position={[.035,.11,0]}>
      <mesh rotation-x={-Math.PI/2}><ringGeometry args={[.04,position ? .95 : .39,48,1,0,.43]} />
        <meshBasicMaterial color="#54e8eb" transparent opacity={.22} depthWrite={false} side={THREE.DoubleSide} /></mesh>
      <mesh position-x={position ? .50 : .21}><boxGeometry args={[position ? .91 : .35,.004,.004]} /><meshBasicMaterial color="#85ffff" /></mesh>
    </group>}
  </group>
}

function AnimationClock({ active }: { active: boolean }) {
  const invalidate = useThree(s => s.invalidate)
  useEffect(() => {
    if (!active || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => { if (!document.hidden) invalidate() }, 1000 / 20)
    return () => clearInterval(timer)
  }, [active, invalidate])
  return null
}

function Light({ keyOff = false }: { keyOff?: boolean }) {
  return <><hemisphereLight args={['#fff6e5','#8b9eb9',keyOff ? 1.75 : 2.1]} /><directionalLight position={[5,9,4]} intensity={keyOff ? 0 : 2.3} />
    <directionalLight position={[-6,7,-5]} intensity={0.55} color="#9fc4ff" /></>
}

const noFx = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('nofx')
const coarsePointer = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/**
 * Sonnenlicht mit weichen Schatten für die Materialien-Ansicht: Möbel werfen Schatten auf Boden und aufeinander.
 * Böden und Wände sind eigene Shader ohne Licht – ein Schattenfänger direkt über dem Boden nimmt die Schatten auf.
 */
export function ShadowRig({ bounds, on }: { bounds: ReturnType<typeof planBounds>; on: boolean }) {
  const light = useRef<THREE.DirectionalLight>(null)
  const scene = useThree((s) => s.scene), invalidate = useThree((s) => s.invalidate)
  const { center, size } = useMemo(() => ({ center: bounds.box.getCenter(new THREE.Vector3()), size: bounds.box.getSize(new THREE.Vector3()) }), [bounds])
  useLayoutEffect(() => {
    const l = light.current; if (!l) return
    l.target.position.set(center.x, 0, center.z); l.target.updateMatrixWorld()
    const r = Math.max(size.x, size.z) * 0.62 + 0.8, cam = l.shadow.camera
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.5; cam.far = 40
    cam.updateProjectionMatrix(); l.shadow.needsUpdate = true
    invalidate()
  }, [center, size, invalidate, on])
  // Nur feste, beleuchtete Körper werfen Schatten – keine Leuchtebenen, Linien oder durchsichtigen Schichten
  const last = useRef(0)
  useFrame(() => {
    if (!on) return
    const now = performance.now(); if (now - last.current < 900) return
    last.current = now
    scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return
      const mat = Array.isArray(m.material) ? m.material[0] : m.material
      if ((mat as THREE.ShadowMaterial | undefined)?.isShadowMaterial) return
      const solid = !!mat && !mat.transparent && ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial === true || (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial === true)
      m.castShadow = solid; m.receiveShadow = solid
    })
  })
  useEffect(() => { if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug3d')) (window as unknown as { __plan3d?: unknown }).__plan3d = { scene, light: light.current } }, [scene])
  return <>
    <directionalLight ref={light} position={[center.x - 5.2, 9.5, center.z + 3.6]} intensity={on ? 2.9 : 0} castShadow={on}
      shadow-mapSize={[coarsePointer() ? 1024 : 2048, coarsePointer() ? 1024 : 2048]} shadow-bias={-0.0004} shadow-normalBias={0.025} shadow-radius={3} />
    {on && <mesh rotation-x={-Math.PI / 2} position={[center.x, 0.004, center.z]} receiveShadow renderOrder={1}>
      <planeGeometry args={[size.x + 1.2, size.z + 1.2]} /><shadowMaterial transparent opacity={0.5} depthWrite={false} color="#0b1020" />
    </mesh>}
  </>
}

/** Spiegelnde Bühne unter der Wohnung (nur Materialien-Ansicht am Rechner): Wände und Möbel spiegeln sich weich im Boden. */
function Stage({ bounds }: { bounds: ReturnType<typeof planBounds> }) {
  const { center, size } = useMemo(() => ({ center: bounds.box.getCenter(new THREE.Vector3()), size: bounds.box.getSize(new THREE.Vector3()) }), [bounds])
  return <mesh rotation-x={-Math.PI / 2} position={[center.x, -0.014, center.z]} renderOrder={-1}>
    <planeGeometry args={[size.x + 40, size.z + 40]} />
    <MeshReflectorMaterial blur={[280, 90]} resolution={512} mixBlur={1} mixStrength={9} roughness={0.92} depthScale={0.9}
      minDepthThreshold={0.35} maxDepthThreshold={1.25} color="#070d1a" metalness={0.55} mirror={0.35} />
  </mesh>
}

/** Auftakt beim Öffnen: Kamera schwenkt von oben in die Schrägansicht, Wände und Möbel wachsen aus dem Boden,
 *  ein Laserring läuft von der Station über die Wohnung. Einmal pro Sitzung; Tippen überspringt,
 *  `?nointro` oder reduzierte Bewegung schalten ab, `?intro` erzwingt. */
// ?introtempo=8 verlangsamt den Auftakt (nur zum Prüfen auf langsamen Rechnern)
const INTRO_SLOW = typeof location !== 'undefined' ? Math.min(20, Math.max(1, Number(new URLSearchParams(location.search).get('introtempo')) || 1)) : 1
const INTRO_MS = 3400 * INTRO_SLOW
// Der Auftakt startet mit dem ersten gezeichneten Bild (nicht beim Einhängen): auf langsamen Geräten dauert das
// Übersetzen der Shader, sonst wäre die Animation schon vorbei. Startzeit gilt pro Seitenaufruf.
let introStart: number | null = null
let introSkipped = false
function introWanted() {
  if (typeof window === 'undefined' || introSkipped) return false
  const q = new URLSearchParams(location.search)
  if (q.has('nointro')) return false
  if (q.has('intro')) return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
  try { return !sessionStorage.getItem('omega.robomap.introSeen') } catch { return true }
}
function useIntro() {
  const [wanted] = useState(() => introStart != null || introWanted())
  const [t0, setT0] = useState<number | null>(introStart)
  const [over, setOver] = useState(() => !wanted || introSkipped || (introStart != null && performance.now() - introStart >= INTRO_MS))
  const begin = useCallback((t: number) => setT0(t), [])
  useEffect(() => {
    if (over || t0 == null) return
    const t = setTimeout(() => {
      setOver(true)
      try { sessionStorage.setItem('omega.robomap.introSeen', '1') } catch { /* privat */ }
    }, Math.max(0, INTRO_MS - (performance.now() - t0)))
    return () => clearTimeout(t)
  }, [over, t0])
  const skip = useCallback(() => {
    introSkipped = true; setOver(true)
    try { sessionStorage.setItem('omega.robomap.introSeen', '1') } catch { /* privat */ }
  }, [])
  return { on: !over, t0, begin, skip }
}
/** Merkt sich das erste gezeichnete Bild als Startzeit des Auftakts. */
function IntroClock({ onStart }: { onStart: (t: number) => void }) {
  const invalidate = useThree((s) => s.invalidate)
  useFrame(() => { if (introStart == null) { introStart = performance.now(); onStart(introStart) } })
  useEffect(() => { invalidate() }, [invalidate])
  return null
}
const easeOut3 = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3)
const easeInOut3 = (k: number) => { const x = Math.min(1, Math.max(0, k)); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 }

function IntroRise({ on, t0, children }: { on: boolean; t0: number | null; children: ReactNode }) {
  const g = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  useFrame(() => {
    if (!g.current) return
    const e = on ? (t0 == null ? 0 : easeOut3((performance.now() - t0 - 650 * INTRO_SLOW) / (1500 * INTRO_SLOW))) : 1
    g.current.scale.y = Math.max(0.002, e)
    if (on) invalidate()
  })
  return <group ref={g}>{children}</group>
}

function IntroWave({ on, t0, origin, bounds }: { on: boolean; t0: number | null; origin: V2 | null; bounds: ReturnType<typeof planBounds> }) {
  const m = useRef<THREE.Mesh>(null), mat = useRef<THREE.MeshBasicMaterial>(null)
  const c = useMemo(() => origin ? new THREE.Vector3(origin.x / 100, 0, origin.y / 100) : bounds.box.getCenter(new THREE.Vector3()), [origin, bounds])
  const reach = useMemo(() => {
    let r = 0
    for (const p of bounds.corners) r = Math.max(r, Math.hypot(p.x - c.x, p.z - c.z))
    return r + 0.5
  }, [bounds, c])
  useFrame(() => {
    if (!m.current || !mat.current) return
    const k = t0 == null ? -1 : (performance.now() - t0 - 250 * INTRO_SLOW) / (1700 * INTRO_SLOW)
    m.current.visible = on && k > 0 && k < 1
    const r = 0.15 + easeOut3(k) * reach
    m.current.scale.set(r, r, 1)
    mat.current.opacity = 0.85 * (1 - Math.max(0, k)) ** 1.4
  })
  return <mesh ref={m} rotation-x={-Math.PI / 2} position={[c.x, 0.04, c.z]} renderOrder={30} visible={false}>
    <ringGeometry args={[0.955, 1, 128]} />
    <meshBasicMaterial ref={mat} color="#62f3ff" transparent depthWrite={false} depthTest={false} blending={THREE.AdditiveBlending} toneMapped={false} side={THREE.DoubleSide} />
  </mesh>
}

function IntroCamera({ on, t0 }: { on: boolean; t0: number | null }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; enabled: boolean; update: () => void } | null
  const end = useRef<{ pos: THREE.Vector3; zoom: number; target: THREE.Vector3 } | null>(null)
  const done = useRef(false)
  useFrame(() => {
    if (done.current || !controls || !(camera instanceof THREE.OrthographicCamera)) return
    if (!end.current) end.current = { pos: camera.position.clone(), zoom: camera.zoom, target: controls.target.clone() }
    const f = end.current
    const k = on ? (t0 == null ? 0 : (performance.now() - t0) / (2900 * INTRO_SLOW)) : 1
    if (k >= 1) {
      camera.position.copy(f.pos); camera.zoom = f.zoom; camera.updateProjectionMatrix()
      controls.enabled = true; controls.update(); done.current = true
      return
    }
    const e = easeInOut3(k)
    const sph = new THREE.Spherical().setFromVector3(f.pos.clone().sub(f.target))
    const phi0 = 0.05, theta0 = sph.theta + 0.85
    const now = new THREE.Spherical(sph.radius, phi0 + (sph.phi - phi0) * e, theta0 + (sph.theta - theta0) * e)
    camera.position.copy(f.target).add(new THREE.Vector3().setFromSpherical(now))
    camera.lookAt(f.target)
    camera.zoom = f.zoom * (0.58 + 0.42 * e)
    camera.updateProjectionMatrix()
    controls.enabled = false
  })
  return null
}

/** Nachbearbeitung wie in der Roboterkarte: Leuchten der Laser- und Spurebenen, ruhige Tonwerte, Vignette;
 *  in der Materialien-Ansicht zusätzlich Umgebungsverdeckung (Ecken, Möbelfüße). ?nofx schaltet ab. */
function PlanEffects({ materials }: { materials: boolean }) {
  if (noFx()) return null
  const coarse = coarsePointer()
  return <EffectComposer multisampling={coarse ? 0 : 4} frameBufferType={THREE.HalfFloatType} enableNormalPass={false}>
    {materials ? <N8AO aoRadius={0.55} distanceFalloff={0.6} intensity={2.4} color="#05070d" halfRes={coarse} quality={coarse ? 'performance' : 'medium'} /> : <></>}
    <Bloom mipmapBlur intensity={materials ? 0.45 : 0.7} luminanceThreshold={materials ? 0.78 : 0.62} luminanceSmoothing={0.28} radius={0.66} />
    <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    <Vignette offset={0.24} darkness={0.62} />
  </EffectComposer>
}

interface FurnitureProps {
  assistant: React.ReactNode
  floor: RoboFloor; state: HrState | null; position: V2 | null; caps: HrCaps | null
  path: V2[]; onSimulation?: () => void
  /** echte Laserkarte im Grundriss (ausgerichtet), mit letzter Fahrt */
  twin?: ScanTwin | null
  /** Gerätename aus der Bridge */
  name?: string
  alignHref?: string
  /** aufgezeichnete Fahrten zur aktuellen Karte */
  runs?: HrRun[]; runId?: string | null; onRun?: (id: string | null) => void; resCm?: number
  /** alle Fahrten übereinander (Wärmebild, vergessene Stellen) */
  heat?: HistoryHeat | null
  /** nie gesaugte Stelle gezielt nachreinigen (nur wenn die Bridge Zonenreinigung kann und Staubi steht) */
  onCleanSpot?: (box: { x0: number; y0: number; x1: number; y1: number }) => void
  busy: boolean; feedback?: string; onSetup: () => void
  onCmd: (action: 'start' | 'stop' | 'home' | 'pause' | 'locate') => void; onFan: (level: string) => void
}

const m1 = (cm: number) => (cm / 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' m'

export function FurnitureFocus({ assistant, floor, state, position, path, onSimulation, caps, busy, feedback, onSetup, onCmd, onFan, twin, name, alignHref, runs, runId, onRun, resCm, heat, onCleanSpot }: FurnitureProps) {
  const [heatOn, setHeatOn] = useState(false)
  const [spotsOn, setSpotsOn] = useState(false)
  const entrance = useMemo(() => floor.roboLayout === 'wohnung' ? floor.walls.find(w => w.id === 'eingang' && Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 20) : undefined, [floor])
  const [doorOpen, setDoorOpen] = useState(false)
  const [scanOn, setScanOn] = useState(true)
  const [routeOn, setRouteOn] = useState(true)
  const [coverOn, setCoverOn] = useState(false)
  // Reiter im Laserscan-Feld schalten die passenden Ebenen (danach frei umschaltbar)
  const [tab, setTab] = useState<TwinTab>('run')
  // Ein Vorschlag in Alltagssprache für die Gerätekarte: größte nie gesaugte Stelle, sonst ein lange nicht gesaugter Raum
  const tipNow = useMemo(() => {
    if (!heat) return null
    const f = heat.forgotten.find((x) => x.area >= 0.5)
    const fmt = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 })
    if (f) return { text: `${f.room}: ${fmt(f.area)} m² wurden in ${heat.runs} Fahrten nie gesaugt${f.under ? ' – unter ' + (f.under === 'Stühlen' ? 'den Stühlen' : (/^(Kommode|Küchenzeile|Wanne)$/.test(f.under) ? 'der ' : 'dem ') + f.under) : ''}.`, spot: f }
    const old = heat.rooms.filter((r) => r.last && Date.now() / 1000 - r.last > 3 * 86400).sort((a, b) => (a.last ?? 0) - (b.last ?? 0))[0]
    if (old?.last) return { text: `${old.name} wurde seit ${Math.floor((Date.now() / 1000 - old.last) / 86400)} Tagen nicht gesaugt.`, spot: null }
    return null
  }, [heat])
  const [tipArmed, setTipArmed] = useState(false)
  useEffect(() => { if (!tipArmed) return; const t = setTimeout(() => setTipArmed(false), 4000); return () => clearTimeout(t) }, [tipArmed])
  const plannedOrder = useMemo(() => (floor.robo?.plan?.order ?? []).map((id) => floor.rooms.find((r) => r.id === id)?.name).filter((n): n is string => !!n), [floor])
  // Zeitraffer im Verlauf: Fahrt für Fahrt aufbauen, die aktuelle leuchtet
  const [heatStep, setHeatStep] = useState<number | null>(null)
  useEffect(() => {
    if (heatStep == null || !heat) return
    const t = setTimeout(() => setHeatStep((k) => (k == null ? null : k >= heat.order.length ? null : k + 1)), heatStep >= heat.order.length ? 1600 : 1100)
    return () => clearTimeout(t)
  }, [heatStep, heat])
  const playHeat = () => { if (heatStep != null) { setHeatStep(null); return } setHeatOn(true); setSpotsOn(false); setHeatStep(1) }
  const blobs = useMemo(() => (twin?.quality.trusted ? scanBlobs(twin, floor) : []), [twin, floor])
  const onTab = (t: TwinTab) => {
    setTab(t); setFocus(null); if (t !== 'hist') setHeatStep(null)
    if (t === 'hist') { setHeatOn(true); setSpotsOn(!!heat?.forgotten.length); setRouteOn(false); setCoverOn(false) }
    else if (t === 'run') { setHeatOn(false); setSpotsOn(false); setRouteOn(true) }
    else { setHeatOn(false); setSpotsOn(false); setRouteOn(false); setCoverOn(false); setScanOn(true) }
  }
  const [checkOn, setCheckOn] = useState(false)
  const [roomsOn, setRoomsOn] = useState(false)
  const replay = useMemo(newReplay, [])
  const [replaying, setReplaying] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [speed, setSpeed] = useState(replay.speed)
  const total = twin?.pathLen[twin.pathLen.length - 1] ?? 0
  useEffect(() => { Object.assign(replay, newReplay(), { speed: replay.speed }); setReplaying(false); setPlaying(false); setProgress(0) }, [twin?.key, twin?.path.length, replay])
  useEffect(() => {
    if (!replaying) return
    const iv = setInterval(() => setProgress(total ? replay.dist / total : 0), 200)
    return () => clearInterval(iv)
  }, [replaying, total, replay])
  const play = () => {
    if (!twin || twin.path.length < 2) return
    if (replay.done || !replaying) { Object.assign(replay, { dist: 0, idx: 0, done: false }) }
    replay.playing = !replay.playing || !replaying
    setReplaying(true); setPlaying(replay.playing); setRouteOn(true)
  }
  const restart = () => { Object.assign(replay, { dist: 0, idx: 0, done: false, playing: true }); setReplaying(true); setPlaying(true); setRouteOn(true) }
  const onSpeed = (v: number) => { replay.speed = v; setSpeed(v) }
  const ended = () => { setPlaying(false); setProgress(1) }
  const [view, setView] = useState<PlanView>(() => new URLSearchParams(location.search).get('perspektive') === '2d' ? 'top' : 'orbit')
  const [names, setNames] = useState(false)
  // Standard ist die realistische Ansicht; die Wahl wird gemerkt (eigener Schlüssel), ?stil=kontur|materialien hat Vorrang
  const [style, setStyleRaw] = useState<'contour' | 'rooms' | 'materials'>(() => {
    const q = new URLSearchParams(location.search).get('stil')
    if (q === 'materialien') return 'materials'
    if (q === 'kontur') return 'contour'
    try { const saved = localStorage.getItem('omega.robomap.planStil'); if (saved === 'contour' || saved === 'rooms' || saved === 'materials') return saved } catch { /* privat */ }
    return 'materials'
  })
  const setStyle = (v: 'contour' | 'rooms' | 'materials') => { setStyleRaw(v); try { localStorage.setItem('omega.robomap.planStil', v) } catch { /* privat */ } }
  const materials = style === 'materials'
  // In der echten Ansicht stören die Laserstriche an den Wänden – dort erst mit dem Reiter „Plan“ zeigen
  useEffect(() => { setScanOn(!materials) }, [materials])
  const intro = useIntro()
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!expanded) return
    const exit = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) { event.stopImmediatePropagation(); setExpanded(false) }
    }
    window.addEventListener('keydown', exit, true)
    return () => window.removeEventListener('keydown', exit, true)
  }, [expanded])
  const [reset, setReset] = useState(0)
  // Heranfahren an eine Stelle (z. B. nie gesaugte Fläche), „Einpassen“ zeigt wieder alles
  const [focus, setFocus] = useState<V2 | null>(null)
  const focusBounds = useMemo(() => {
    if (!focus) return null
    const r = 170, corners: THREE.Vector3[] = []
    for (const [dx, dy] of [[-r, -r], [r, -r], [r, r], [-r, r]]) for (const h of [-0.04, 0.52]) corners.push(new THREE.Vector3((focus.x + dx) / 100, h, (focus.y + dy) / 100))
    return { box: new THREE.Box3().setFromPoints(corners), corners }
  }, [focus])
  const labelsLayer = useRef<HTMLDivElement>(null)
  const zones = useMemo(() => boundaries(floor), [floor])
  const labels = useMemo(() => {
    const base = annotations(floor, zones, names && !roomsOn)
    const out = [...base]
    if (roomsOn && twin) out.push(...twin.rooms.filter((r) => r.area >= 1).map((r) => ({ text: r.name + ' · Scan', anchor: new THREE.Vector3(r.label.x / 100, 0.3, r.label.y / 100), kind: 'scan' })))
    if (tab === 'scan' && scanOn) out.push(...blobs.slice(0, 4).map((bl) => ({ text: m1(bl.len) + ' Kante nicht im Plan', anchor: new THREE.Vector3(bl.c.x / 100, 0.3, bl.c.y / 100), kind: 'scan' })))
    if (spotsOn && heat) out.push(...heat.forgotten.slice(0, 6).map((f) => ({ text: f.area.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' m² nie erreicht' + (f.under ? ' · unter ' + f.under : ''), anchor: new THREE.Vector3(f.c.x / 100, 0.12, f.c.y / 100), kind: 'forgot' })))
    return out
  }, [floor, zones, names, roomsOn, twin, spotsOn, heat, tab, scanOn, blobs])
  const bounds = useMemo(() => planBounds(floor), [floor])
  const dock = useMemo(() => floor.robo?.dock && planDock(floor.robo.dock), [floor])
  const docked = state?.state === 'charging' || state?.state === 'docked' || state?.state === 'emptying'
  const moving = state?.state === 'cleaning' || state?.state === 'returning'
  const drawnPosition = dock && docked ? dock.robot : position
  // Laufende Fahrt mit Live-Spur: Staubi fährt die neuen Stücke flüssig nach (siehe LiveBot)
  const liveReplay = useMemo(newReplay, [])
  const liveFollow = !!twin && twin.routeLive && moving && !!position && !replaying && twin.path.length > 1
  useEffect(() => { if (new URLSearchParams(location.search).has('debug3d')) Object.assign(window, { __live: { liveReplay, replay, twin, liveFollow } }) }, [liveReplay, replay, twin, liveFollow])
  const query = new URLSearchParams(location.search)
  query.set('ansicht', 'laser')
  query.set('live', '')
  const trail = useMemo(() => path.map(p => new THREE.Vector3(p.x/100, .03, p.y/100)), [path])
  const mapUrl = location.pathname + '?' + query.toString()
  const can = (feature: string) => caps?.features?.includes(feature)
  // Fahrbefehle bewegen den echten Roboter: zweimal tippen (zweiter Tipp innerhalb von 4 s)
  const [armed, setArmed] = useState<'start' | 'stop' | 'home' | null>(null)
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(null), 4000); return () => clearTimeout(t) }, [armed])
  const confirmed = (a: 'start' | 'stop' | 'home') => { if (armed === a) { setArmed(null); onCmd(a) } else setArmed(a) }
  return <main className={'rm-focus' + (expanded ? ' rm-plan-expanded' : '')}>
    <header><div><h1>{floor.name || 'Wohnung'}</h1>
      <p>Live · Grundriss · {floor.rooms.filter(r => r.zoneType !== 'outdoor').length} Räume</p></div>
      <nav>{assistant}{onSimulation && <button onClick={onSimulation}>Simulation</button>}<a href={mapUrl}><ScanLine size={16} />Roboterkarte</a>
        <button onClick={onSetup} aria-label="Verbindung" title="Verbindung"><Radio size={17} /></button></nav></header>
    <div className="rm-focus-world" role="region" aria-label="Interaktiver Wohnungsgrundriss">
      <div className="rm-focus-viewport">
      <Canvas frameloop="demand" orthographic camera={{ position: [8,12,10], near: .01, far: 250 }} dpr={[1,2]}
        gl={{ antialias: true, alpha: true }} shadows>
        <color attach="background" args={['#050b19']} />
        <Light keyOff={materials && !noFx()} />{!noFx() && <ShadowRig bounds={bounds} on={materials} />}<PlanEffects materials={materials} /><AnimationClock active={!!dock && docked || !!drawnPosition && moving || !!twin && (scanOn || replaying || checkOn || spotsOn || heatStep != null)} />
        {materials && !noFx() && !coarsePointer() && <Stage bounds={bounds} />}
        <IntroRise on={intro.on} t0={intro.t0}>
          <PlanShell entrance={entrance} doorOpen={doorOpen} onDoor={() => setDoorOpen(open => !open)} floor={floor} materials={materials} roomColors={style === 'rooms'} zones={zones} />
          {materials && floor.furniture.filter(item => !item.hidden).map(item => <Piece key={item.id} item={item} />)}
          {dock && <PlanStation dock={dock} docked={docked} />}
        </IntroRise>
        {intro.on && <IntroWave on={intro.on} t0={intro.t0} origin={twin?.charger ?? dock?.c ?? null} bounds={bounds} />}
        {twin && scanOn && twin.walls.length > 0 && <ScanCurtain twin={twin} origin={twin.charger ?? dock?.c ?? null} />}
        {twin && (coverOn || replaying) && twin.cover && <CoverageFloor cover={twin.cover} twin={twin} replay={replay} progressive={replaying} />}
        {twin && checkOn && twin.issues.length > 0 && <IssueMarks issues={twin.issues} />}
        {twin && roomsOn && twin.rooms.length > 0 && <ScanRooms rooms={twin.rooms} />}
        {twin && heat && (heatOn || heatStep != null) && <HeatFloor heat={heat} grid={twin.grid} upTo={heatStep} />}
        {twin && heat && spotsOn && heat.forgotten.length > 0 && <ForgottenFloor heat={heat} grid={twin.grid} />}
        {twin && routeOn && twin.path.length > 1 ? <RouteTrail twin={twin} replay={liveFollow ? liveReplay : replay} live={twin.routeLive} />
          : trail.length > 1 && <Line points={trail} color="#68e2e3" lineWidth={2} />}
        {twin && replaying && twin.path.length > 1 && <ReplayBot twin={twin} replay={replay} onEnd={ended} />}
        {liveFollow && twin && <LiveBot twin={twin} replay={liveReplay} />}
        {drawnPosition && !(replaying && playing) && !liveFollow && <Dustin position={drawnPosition} state={state} />}
        <PlanCamera bounds={focusBounds ?? bounds} view={view} reset={reset} />
        <IntroCamera on={intro.on} t0={intro.t0} />
        {intro.on && intro.t0 == null && <IntroClock onStart={intro.begin} />}
        <ProjectLabels labels={labels} layer={labelsLayer} />
      </Canvas>
      <LabelLayer labels={labels} layer={labelsLayer} />
      {intro.on && <button className={'rm-intro' + (intro.t0 != null ? ' run' : '')} style={INTRO_SLOW > 1 ? { animationDuration: INTRO_MS + 'ms' } : undefined} onClick={intro.skip} aria-label="Auftakt überspringen">
        <span className="rm-intro-mark"><b>{name || 'Staubi'}</b>
          <span>{floor.name || 'Wohnung'} · {floor.rooms.filter(r => r.zoneType !== 'outdoor').length} Räume</span>
          <i>{state ? STATE_DE[state.state] : 'Verbinde …'}{state?.battery != null ? ' · ' + state.battery + ' %' : ''}</i></span>
      </button>}
      </div>
      {twin && <TwinPanel twin={twin} scanOn={scanOn} routeOn={routeOn} coverOn={coverOn} checkOn={checkOn} roomsOn={roomsOn} onRooms={() => setRoomsOn((v) => !v)}
        onScan={() => setScanOn((v) => !v)} onRoute={() => setRouteOn((v) => !v)} onCover={() => setCoverOn((v) => !v)} onCheck={() => setCheckOn((v) => !v)}
        playing={playing} progress={progress} speed={speed} onPlay={play} onRestart={restart} onSpeed={onSpeed} alignHref={alignHref ?? mapUrl}
        runs={runs} runId={runId} onRun={onRun} resCm={resCm}
        heat={heat} heatOn={heatOn} onHeat={() => setHeatOn((v) => !v)} spotsOn={spotsOn} onSpots={() => setSpotsOn((v) => !v)} onTab={onTab} blobs={blobs} heatStep={heatStep} onHeatPlay={playHeat} onFocusSpot={(c) => { setSpotsOn(true); setFocus(c) }} focused={!!focus} onUnfocus={() => setFocus(null)}
        plannedOrder={plannedOrder} onCleanSpot={onCleanSpot} busy={!!busy} />}
      {replaying && twin && <div className="rm-twin-clock" aria-live="off">{twin.routeLive ? 'Laufende Fahrt' : 'Letzte Fahrt'} · {Math.round(progress * total / 100)} m · {Math.round(progress * total / DRIVE_CM_S / 60)} min Fahrzeit · {speed}×</div>}
    </div>
    <nav className="rm-plan-tools" aria-label="Grundrissdarstellung">
      <div role="group" aria-label="Perspektive">
        <button aria-pressed={view === 'orbit'} aria-label="3D" title="3D-Ansicht" onClick={() => setView('orbit')}><Box size={15} /><span className="lbl">3D</span></button>
        <button aria-pressed={view === 'top'} aria-label="Draufsicht" title="Draufsicht" onClick={() => setView('top')}><MapIcon size={15} /><span className="lbl">Draufsicht</span></button>
      </div>
      <div role="group" aria-label="Darstellung">
        <button aria-pressed={names} aria-label="Raumnamen" title="Raumnamen" onClick={() => setNames(v => !v)}><Tag size={15} /><span className="lbl">Raumnamen</span></button>
        <button aria-pressed={style === 'rooms'} aria-label="Raumfarben" title="Raumfarben" onClick={() => setStyle(style === 'rooms' ? 'contour' : 'rooms')}><Palette size={15} /><span className="lbl">Raumfarben</span></button>
        <button aria-pressed={materials} aria-label="Materialien" title="Materialien" onClick={() => setStyle(materials ? 'contour' : 'materials')}><Layers3 size={15} /><span className="lbl">Materialien</span></button>
        {entrance && <button aria-label="Eingangstür" title={doorOpen ? 'Eingangstür im Grundriss schließen' : 'Eingangstür im Grundriss öffnen'} aria-pressed={doorOpen} onClick={() => setDoorOpen(open => !open)}><DoorOpen size={15} /><span className="lbl">Eingangstür</span></button>}
        <button aria-label="Einpassen" title="Grundriss einpassen" onClick={() => { setFocus(null); setReset(v => v + 1) }}><Maximize size={15} /></button>
        <button aria-label={expanded ? 'Kartenfokus beenden' : 'Kartenfokus'} title={expanded ? 'Kartenfokus beenden' : 'Nur die Wohnung anzeigen'} aria-pressed={expanded} onClick={() => setExpanded(v => !v)}>{expanded ? <Shrink size={15} /> : <Expand size={15} />}</button>
      </div>
    </nav>
    <aside className="rm-focus-dustin" aria-label={(name || 'Saugroboter') + ' · Geräteansicht'}>
      <div className="rm-focus-detail"><Canvas frameloop="demand" camera={{position:[.38,.49,.55],fov:37,near:.01,far:5}} dpr={[1,1.5]}
        onCreated={({camera}) => camera.lookAt(0,.06,0)}><color attach="background" args={['#0b1524']} /><Light /><AnimationClock active={moving} /><Dustin state={state} /></Canvas></div>
      <div><h2>{name || 'Saugroboter'}</h2><p>{state ? STATE_DE[state.state] : 'Status ausstehend'}{state?.battery != null && ' · ' + state.battery + ' %'}{state?.source === 'cloud' ? ' · Tuya Cloud' : state?.source === 'robot' ? ' · lokal' : ''}</p>
      <small>{dock && docked ? 'An der Station · Standort laut Grundriss' : position ? (twin?.routeLive ? 'Live · Position und Spur etwa alle 15 s' : 'Position aus der Roboterkarte') : moving ? 'Unterwegs · die Fahrspur kommt nach der Fahrt' : 'Position im Grundriss offen'}
        {moving && state?.clean_area != null ? ` · ${state.clean_area} m²${state.clean_time != null ? ' in ' + state.clean_time + ' min' : ''}` : ''}</small>
      {tipNow && <div className="rm-device-tip"><span>{tipNow.text}</span>
        {tipNow.spot && (onCleanSpot
          ? <button className={tipArmed ? 'armed' : undefined} disabled={!!busy} title="Staubi fährt los und reinigt nur diese Stelle"
              onClick={() => { const sp = tipNow.spot!; if (tipArmed) { setTipArmed(false); onCleanSpot(sp.box) } else { setTipArmed(true); setSpotsOn(true); setFocus(sp.c) } }}>{tipArmed ? 'Wirklich losfahren?' : 'Nachreinigen'}</button>
          : <button onClick={() => { setSpotsOn(true); setFocus(tipNow.spot!.c) }}>Zeigen</button>)}
      </div>}
      <div className="rm-device-tools">
        {can('start') && <button className={armed === 'start' ? 'armed' : undefined} disabled={!state || busy || state.state === 'cleaning'} onClick={() => confirmed('start')}>{armed === 'start' ? 'Wirklich starten?' : state?.state === 'paused' ? 'Fortsetzen' : 'Start'}</button>}
        {can('pause') && moving && <button disabled={busy} onClick={() => onCmd('pause')}>Pause</button>}
        {can('stop') && <button className={armed === 'stop' ? 'armed' : undefined} disabled={!state || busy || (!moving && state.state !== 'paused')} onClick={() => confirmed('stop')}>{armed === 'stop' ? 'Wirklich stoppen?' : 'Stopp'}</button>}
        {can('home') && <button className={armed === 'home' ? 'armed' : undefined} disabled={!state || busy || docked || state.state === 'returning'} onClick={() => confirmed('home')}><House size={14} />{armed === 'home' ? 'Wirklich zur Station?' : 'Zur Station'}</button>}
        {can('locate') && <button disabled={!state || busy} title="Staubi meldet sich mit einem Ton" onClick={() => onCmd('locate')}>Orten</button>}
        {caps?.features?.includes('room_target') && <a href={mapUrl}>Raum auf der Karte wählen</a>}
        {can('remote') && <a href={mapUrl + '&remote=1'}>Fernbedienung</a>}
        {can('fan') && <label>Saugstärke <select disabled={!state || busy} value={state?.fan ?? ''} onChange={e => onFan(e.target.value)}>
          {!caps?.fan_levels?.includes(state?.fan ?? '') && <option value="">Wählen</option>}
          {caps?.fan_levels?.map(level => <option key={level} value={level}>{levelDe(level)}</option>)}</select></label>}
        {can('zones') && <a href={mapUrl + '&zone=1'}>Zone wählen</a>}
      </div>
      {feedback && <small role="status">{feedback}</small>}</div>
    </aside>
  </main>
}
