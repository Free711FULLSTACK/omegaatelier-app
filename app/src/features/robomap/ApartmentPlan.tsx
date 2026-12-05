import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import { OrbitControls as OrbitControl } from 'three-stdlib'
import * as THREE from 'three'
import { buildFurniture, buildWalls, Dock } from './RoboMapScene'
import { inPoly, mapFurnitureItem, wallPieces, type Dock as DockPose, type MapShape, type RoboFloor, type V2 } from './model'
import { newLive } from './store'
import { furnVert, furnFrag, wallFrag } from './shaders'

export type PlanView = 'orbit' | 'top'
const cm = (p: V2, height = 0) => new THREE.Vector3(p.x / 100, height, p.y / 100)
const shapeOf = (points: V2[]) => new THREE.Shape(points.map(p => new THREE.Vector2(p.x / 100, -p.y / 100)))
const mean = (poly: V2[]) => poly.reduce((v, p) => ({ x: v.x + p.x / poly.length, y: v.y + p.y / poly.length }), { x: 0, y: 0 })

const surfaceVert = `
varying vec2 vPlan;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.);
  vPlan = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`
const surfaceFrag = `
uniform vec3 tint, stripe;
uniform float stepSize, opacity, direction;
varying vec2 vPlan;
void main() {
  float u = (vPlan.x + direction * vPlan.y) / stepSize;
  float width = clamp(fwidth(u), .003, .5);
  float ink = smoothstep(.22-width, .22+width, abs(fract(u)-.5));
  gl_FragColor = vec4(mix(tint, stripe, ink), opacity);
  #include <colorspace_fragment>
}`
const wallsVert = `
attribute float aV, aKind;
varying float vV, vKind, vReveal, vFlash;
varying vec3 vN;
varying vec2 vXZ;
void main() {
  vV = aV; vKind = aKind; vReveal = 1.; vFlash = 0.;
  vN = normal; vXZ = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`

function Surface({ poly, height, colors, step = .16, direction = 1, opacity = 1 }: {
  poly: V2[]; height: number; colors: [string, string]; step?: number; direction?: number; opacity?: number
}) {
  const shape = useMemo(() => shapeOf(poly), [poly])
  const [base, ink] = colors
  const uniforms = useMemo(() => ({
    tint: { value: new THREE.Color(base) }, stripe: { value: new THREE.Color(ink) },
    stepSize: { value: step }, direction: { value: direction }, opacity: { value: opacity },
  }), [base, ink, step, direction, opacity])
  return <mesh rotation-x={-Math.PI / 2} position-y={height} renderOrder={opacity < 1 ? 6 : 0}>
    <shapeGeometry args={[shape]} />
    <shaderMaterial vertexShader={surfaceVert} fragmentShader={surfaceFrag} uniforms={uniforms}
      side={THREE.DoubleSide} transparent={opacity < 1} depthWrite={opacity === 1} />
  </mesh>
}

function Outline({ poly, h, color, closed = true }: { poly: V2[]; h: number; color: string; closed?: boolean }) {
  const vertices = useMemo(() => {
    const points = closed ? [...poly, poly[0]] : poly
    return new Float32Array(points.flatMap((p, i) => i ? [...cm(points[i-1], h).toArray(), ...cm(p, h).toArray()] : []))
  }, [poly, closed, h])
  return <lineSegments renderOrder={7}><bufferGeometry><bufferAttribute attach="attributes-position"
    args={[vertices, 3]} /></bufferGeometry><lineBasicMaterial color={color} /></lineSegments>
}

type Zone = { kind: 'nogo' | 'nomop' | 'vwall'; poly: V2[]; text: string }
function boundaries(floor: RoboFloor): Zone[] {
  const regs = floor.robo
  return [
    ...(regs?.nogo ?? []).filter(z => z.poly.length >= 3).map(z => ({ kind: 'nogo' as const, poly: z.poly, text: ['Sperrzone', z.label].filter(Boolean).join(' · ') })),
    ...(regs?.noMop ?? []).filter(z => z.poly.length >= 3).map(z => ({ kind: 'nomop' as const, poly: z.poly, text: ['Wischverbot', z.label].filter(Boolean).join(' · ') })),
    ...(regs?.vwalls ?? []).map(z => ({ kind: 'vwall' as const, poly: [z.a, z.b], text: ['Virtuelle Wand', z.label].filter(Boolean).join(' · ') })),
  ]
}
function Boundary({ zone }: { zone: Zone }) {
  const { kind, poly } = zone
  const color = kind === 'nomop' ? '#5be2f3' : '#ffa45d'
  const height = kind === 'vwall' ? .19 : .055
  const vertices = useMemo(() => {
    const pts: number[] = []
    const n = kind === 'vwall' ? 1 : poly.length
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      for (const v of [cm(a), cm(b), cm(b, height), cm(a), cm(b, height), cm(a, height)]) pts.push(...v.toArray())
    }
    return new Float32Array(pts)
  }, [poly, height, kind])
  return <group>
    {kind !== 'vwall' && <Surface poly={poly} height={.023} colors={kind === 'nomop' ? ['#123b4b', '#3fb3ce'] : ['#794424', '#e88b40']} step={.13} direction={-1} opacity={.48} />}
    <mesh renderOrder={6}><bufferGeometry><bufferAttribute attach="attributes-position" args={[vertices, 3]} /></bufferGeometry>
      <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={.43} depthWrite={false} /></mesh>
    <Outline poly={poly} h={height} color={color} closed={kind !== 'vwall'} />
  </group>
}

export function planBounds(floor: RoboFloor) {
  const points = [...floor.rooms.flatMap(r => r.polygon), ...floor.walls.flatMap(w => [w.a, w.b])]
  const corners = points.flatMap(p => [cm(p, -.04), cm(p, .52)])
  return { box: new THREE.Box3().setFromPoints(corners), corners }
}

export function PlanCamera({ bounds, view, reset }: { bounds: ReturnType<typeof planBounds>; view: PlanView; reset: number }) {
  const controls = useRef<OrbitControl>(null)
  const { camera, size } = useThree()
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.OrthographicCamera) || !controls.current || !size.width || !size.height) return
    const { box, corners } = bounds
    const target = box.getCenter(new THREE.Vector3())
    const portrait = size.height > size.width * 1.35
    const arm = view === 'top'
      ? new THREE.Vector3(portrait ? .0001 : 0, 1, portrait ? 0 : .0001)
      : portrait ? new THREE.Vector3(1.6, 1.55, .55) : new THREE.Vector3(.42, .94, 1.12)
    arm.normalize()
    const distance = box.getSize(new THREE.Vector3()).length() * 2 + 2
    camera.position.copy(target).addScaledVector(arm, distance)
    controls.current.target.copy(target)
    controls.current.update()
    camera.updateMatrixWorld()
    const projected = new THREE.Box2()
    for (const corner of corners) {
      const p = corner.clone().applyMatrix4(camera.matrixWorldInverse)
      projected.expandByPoint(new THREE.Vector2(p.x, p.y))
    }
    const offset = projected.getCenter(new THREE.Vector2())
    const recenter = new THREE.Vector3(offset.x, offset.y, 0).applyQuaternion(camera.quaternion)
    controls.current.target.add(recenter)
    camera.position.add(recenter)
    controls.current.update()
    const extent = projected.getSize(new THREE.Vector2())
    const zoom = Math.min(size.width / extent.x, size.height / extent.y) * (size.width < 600 ? .90 : .94)
    camera.zoom = zoom
    camera.near = .01
    camera.far = distance * 5
    camera.updateProjectionMatrix()
    controls.current.minZoom = zoom * .45
    controls.current.maxZoom = zoom * 6
  }, [bounds, camera, size.width, size.height, view, reset])
  return <OrbitControls ref={controls} makeDefault enableDamping={false} enableRotate={view === 'orbit'}
    minPolarAngle={0} maxPolarAngle={Math.PI * .465} />
}

const roomPalette: [string, string][] = [
  ['#927eab','#a18bbd'], ['#7599b4','#83a9bf'], ['#9a9975','#b2ac84'],
  ['#639b90','#79af9f'], ['#a47c84','#b99197'], ['#ab9274','#c4a683'],
]

const finishFrag = `
varying vec2 vPlan;
uniform bool tiled;
float seed(vec2 index) { return fract(sin(dot(index, vec2(19.37,63.41))) * 4152.37); }
void main() {
  vec2 units = tiled ? vPlan / .36 : vPlan / vec2(1.48,.19);
  if (!tiled) units.x += .37 * floor(units.y);
  vec2 board = floor(units), f = fract(units);
  vec2 edge = min(f, 1. - f) / max(fwidth(units), vec2(.001));
  float seam = smoothstep(.1, 1.3, min(edge.x, edge.y));
  float grain = sin(f.y * 97. + 2. * sin(f.x * 8.) + 4. * seed(board));
  vec3 wood = mix(vec3(.30,.16,.08), vec3(.60,.37,.19), .35 + .45 * seed(board) + .09 * grain);
  vec3 tile = mix(vec3(.53,.50,.44), vec3(.71,.69,.63), seed(board)*.75);
  vec3 surface = tiled ? tile : wood;
  gl_FragColor = vec4(mix(surface * .55, surface, seam),1.);
  #include <colorspace_fragment>
}`
function FinishedFloor({ polygon, tiled }: { polygon: V2[]; tiled: boolean }) {
  const shape = useMemo(() => shapeOf(polygon), [polygon])
  const uniforms = useMemo(() => ({ tiled: { value: tiled } }), [tiled])
  return <mesh rotation-x={-Math.PI/2}><shapeGeometry args={[shape]} />
    <shaderMaterial vertexShader={surfaceVert} fragmentShader={finishFrag} uniforms={uniforms} side={THREE.DoubleSide} />
  </mesh>
}

type EntranceWall = RoboFloor['walls'][number]

function EntranceDoor({ wall, open, onToggle, materials }: {
  wall: EntranceWall; open: boolean; onToggle: () => void; materials: boolean
}) {
  const leaf = useRef<THREE.Group>(null)
  const invalidate = useThree(s => s.invalidate)
  const dx = wall.b.x - wall.a.x, dy = wall.b.y - wall.a.y
  const width = Math.hypot(dx, dy) / 100 - .08
  const height = materials ? 2.03 : .32
  useEffect(() => { invalidate() }, [open, invalidate])
  useFrame((_, dt) => {
    if (!leaf.current) return
    const target = open ? Math.PI / 2 : 0
    const angle = THREE.MathUtils.damp(leaf.current.rotation.y, target, 11, Math.min(dt, .08))
    const finished = Math.abs(angle - target) < .001 || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    leaf.current.rotation.y = finished ? target : angle
    if (!finished) invalidate()
  })
  return <group position={cm(wall.a)} rotation-y={-Math.atan2(dy, dx)}>
    <group position-x={.04} ref={leaf} onClick={e => { if (e.delta < 4) { e.stopPropagation(); onToggle() } }}>
      <mesh position={[width / 2, height / 2, 0]}>
        <boxGeometry args={[width - .007, height, .041]} />
        <meshStandardMaterial color={materials ? '#e5e3dd' : '#7395b5'} roughness={.58} />
      </mesh>
      {materials && <>
        <mesh position={[width * .5, 1.53, -.022]}><sphereGeometry args={[.012, 10, 8]} /><meshStandardMaterial color="#393e41" metalness={.6} /></mesh>
        <mesh position={[width - .09, 1.02, -.028]}><boxGeometry args={[.045, .15, .02]} /><meshStandardMaterial color="#899296" metalness={.7} /></mesh>
        <mesh position={[width - .135, 1.06, -.056]}><boxGeometry args={[.125, .018, .046]} /><meshStandardMaterial color="#b4bec2" metalness={.7} /></mesh>
      </>}
    </group>
  </group>
}

/** Echte Wände für die Materialien-Ansicht: matt warmweiß, Fenster hellblau, unten leicht abgedunkelt; werfen und empfangen Schatten. */
function SolidWallMaterial() {
  const onBeforeCompile = useCallback((sh: { vertexShader: string; fragmentShader: string }) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKind;\nattribute float aV;\nvarying float vKind;\nvarying float vV;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind; vV = aV;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vKind;\nvarying float vV;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.55,.71,.83), vKind * .9);\ndiffuseColor.rgb *= mix(.8, 1., smoothstep(0., .45, vV));')
  }, [])
  return <meshStandardMaterial color="#ece7df" roughness={0.86} metalness={0} onBeforeCompile={onBeforeCompile} />
}

export function PlanShell({ floor, materials, roomColors, zones, entrance, doorOpen, onDoor }: {
  floor: RoboFloor; materials: boolean; roomColors: boolean; zones: Zone[]
  entrance?: EntranceWall; doorOpen: boolean; onDoor: () => void
}) {
  const walls = useMemo(() => buildWalls({ walls: floor.walls.flatMap(w =>
    wallPieces(w === entrance ? { ...w, subtype: 'door', openingWidth: Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) - 8 } : w)
  ) }), [floor, entrance])
  const items = useMemo(() => floor.furniture.filter(f => !f.hidden).flatMap(f => {
    const item = mapFurnitureItem(f)
    if (!item) return []
    const pieces = (f as typeof f & { mapShape?: MapShape }).mapShape?.collision
    if (item.kind !== 'solid' || !pieces || pieces.length < 2 || !pieces.every(p => p.shape === 'box')) return [item]
    const cs = Math.cos(item.rot), sn = Math.sin(item.rot)
    return pieces.flatMap(p => p.shape === 'box' ? [{ ...item, w: p.width, d: p.depth, rot: item.rot + (p.rot ?? 0) * Math.PI / 180,
      c: { x: item.c.x + cs*p.x - sn*p.y, y: item.c.y + sn*p.x + cs*p.y } }] : [])
  }), [floor])
  const furniture = useMemo(() => buildFurniture({ furniture: items.filter(i => i.kind !== 'carpet') }), [items])
  useEffect(() => () => {
    walls.dispose()
    furniture.faceGeo.dispose()
    furniture.edgeGeo.dispose()
  }, [walls, furniture])
  const wallUniforms = useMemo(() => ({ uRobot: { value: new THREE.Vector2(-10000, -10000) } }), [])
  const furnitureUniforms = useMemo(() => ({ uMapT: { value: 5 }, uOpacity: { value: 1.5 } }), [])
  return <>
    <Grid args={[100, 100]} position-y={-.06} cellSize={.5} sectionSize={1} cellThickness={.45} sectionThickness={.85}
      cellColor="#122340" sectionColor="#213952" fadeDistance={65} fadeStrength={1.6} infiniteGrid followCamera={false} />
    {floor.rooms.filter(r => r.zoneType !== 'outdoor' && r.polygon.length >= 3).map((r, i) =>
      materials ? <FinishedFloor key={r.id} polygon={r.polygon} tiled={/bad|küche|kueche|bath|kitchen/i.test(r.name)} /> :
      <Surface key={r.id} poly={r.polygon} height={0} colors={roomColors ? roomPalette[i % roomPalette.length] : ['#050c1c', '#112443']} />)}
    {materials ? <mesh geometry={walls} castShadow receiveShadow><SolidWallMaterial /></mesh>
      : <mesh geometry={walls}><shaderMaterial vertexShader={wallsVert} fragmentShader={wallFrag} uniforms={wallUniforms} /></mesh>}
    {entrance && <EntranceDoor wall={entrance} open={doorOpen} materials={materials} onToggle={onDoor} />}
    {!materials && <>
      {items.filter(i => i.kind === 'carpet').map(i => <group key={i.id}>
        <Surface poly={i.corners} height={.009} colors={['#0e1c30', '#19314a']} direction={-1} step={.065} />
        <Outline poly={i.corners} h={.012} color="#416076" />
      </group>)}
      <mesh geometry={furniture.faceGeo} renderOrder={4}><shaderMaterial transparent depthWrite={false} side={THREE.DoubleSide}
        vertexShader={furnVert} fragmentShader={furnFrag} uniforms={furnitureUniforms} /></mesh>
      <lineSegments geometry={furniture.edgeGeo} renderOrder={5}><lineBasicMaterial color="#a4bcff" transparent opacity={.77} depthWrite={false} /></lineSegments>
    </>}
    {zones.map((zone,i) => <Boundary key={i} zone={zone} />)}
  </>
}

export function PlanStation({ dock, docked }: { dock: DockPose; docked: boolean }) {
  const live = useMemo(newLive, [])
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPx: { value: 1 } }), [])
  useFrame((_, dt) => {
    live.t = 1
    live.display += dt
    live.st.phase = docked ? 'charge' : 'return'
    uniforms.uTime.value = live.display
  }, -1)
  return <Dock sim={{ dock }} live={live} U={uniforms} />
}

export { boundaries }
type Label = { text: string; anchor: THREE.Vector3; kind: string }
export function annotations(floor: RoboFloor, zones: Zone[], names: boolean): Label[] {
  const result: Label[] = zones.map(z => ({ text: z.text, anchor: cm(mean(z.poly), .23), kind: z.kind }))
  if (!names) return result
  for (const room of floor.rooms) {
    if (room.zoneType === 'outdoor' || room.polygon.length < 3) continue
    let center = mean(room.polygon)
    if (!inPoly(center, room.polygon)) {
      const triangles = THREE.ShapeUtils.triangulateShape(room.polygon.map(p => new THREE.Vector2(p.x, p.y)), [])
      if (!triangles.length) continue
      const largest = triangles.map(t => t.map(i => room.polygon[i])).sort((a,b) => area(b) - area(a))[0]
      center = mean(largest)
    }
    result.push({ text: room.name, anchor: cm(center, .32), kind: 'room' })
  }
  return result
}
function area([a,b,c]: V2[]) { return Math.abs((b.x-a.x)*(c.y-a.y) - (c.x-a.x)*(b.y-a.y)) }

type LabelLayerRef = React.RefObject<HTMLDivElement>
export function LabelLayer({ labels, layer }: { labels: Label[]; layer: LabelLayerRef }) {
  return <div className="rm-plan-labels" ref={layer} aria-hidden="true">
    {labels.map((l,i) => <span className={'rm-plan-tag ' + l.kind} key={i}>{l.text}</span>)}
  </div>
}

export function ProjectLabels({ labels, layer }: { labels: Label[]; layer: LabelLayerRef }) {
  const last = useRef(new THREE.Matrix4())
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const width = useThree(s => s.size.width), height = useThree(s => s.size.height)
  useLayoutEffect(() => { last.current.elements.fill(0) }, [labels, width, height])
  useFrame(({camera, size}) => {
    if (layer.current?.children.length !== labels.length) return
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (matrix.equals(last.current)) return
    last.current.copy(matrix)
    const placed: {x:number;y:number;w:number;h:number}[] = []
    labels.forEach((label, index) => {
      const el = layer.current!.children[index] as HTMLElement
      const p = label.anchor.clone().applyMatrix4(matrix)
      const x = (p.x + 1) * size.width / 2, y = (1 - p.y) * size.height / 2
      const w = el.offsetWidth, h = el.offsetHeight
      el.style.visibility = 'hidden'
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return
      for (const dy of [0, -(h+3), h+3, -2*(h+3), 2*(h+3)]) {
        const left = Math.max(3, Math.min(size.width-w-3, x-w/2)), top = y-h/2+dy
        if (top < 2 || top+h > size.height-2 || placed.some(r => left < r.x+r.w+3 && left+w+3 > r.x && top < r.y+r.h+3 && top+h+3 > r.y)) continue
        placed.push({x:left,y:top,w,h})
        el.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)'
        el.style.visibility = 'visible'
        break
      }
    })
  })
  return null
}
