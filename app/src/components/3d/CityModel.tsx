/**
 * CityModel — eine echte Stadt als Umgebung (Claude, 22.11.2026).
 *
 * Quelle: SketchUp-Stadtmodelle aus Nicos „3D Assets" (Amsterdam: historisches
 * Zentrum, ~1,9 × 1,5 km, Fotofassaden). Aufbereitet mit
 * `_claude/tools/citybuild.py` zu einem GLB:
 *   · doppelte Flächen entfernt (SketchUp exportiert Vorder- und Rückseite),
 *     248 k → 124 k Dreiecke, gerendert doppelseitig;
 *   · alle 445 Texturen in EINEM Atlas (4096², Mobil 2048²) — kachelnde
 *     Texturen bleiben kachelnd: Atlasrechteck je Ecke im Attribut `_atlas`,
 *     der Shader rechnet fract()/clamp() und `textureGrad` (keine Nahtlinien
 *     zwischen den Kacheln, weil die Ableitungen von der ungebrochenen UV kommen);
 *   · eine Nah-Kachel (150 m um das Grundstück) plus wenige Fernkacheln, Wasser
 *     getrennt; meshopt + Quantisierung (6,6 MB statt 100 MB Collada).
 * Ergebnis: ~20 Draw-Calls für die ganze Stadt statt ~450 (ein Material).
 *
 * Koordinaten: Ursprung = Straßenkante vor dem Grundstück, +Z zeigt zur Gracht,
 * y 0 = Straßenniveau. Das Haus steht mit seiner Vorderseite (z = hM) an dieser
 * Kante. Häuser, die auf dem Grundstück stehen, werden zur Laufzeit ausgeblendet
 * (Indexpuffer der Nah-Kachel ohne deren Dreiecke) — dadurch stimmen auch
 * Schatten, Kontaktschatten und AO, die eigene Materialien benutzen.
 */
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'

import { CITIES, type CityId } from './cities'
import { grassTexture } from '@/lib/proceduralTextures'
import type { Floor } from '@/types'
import { setCityOccluders } from './cityView'
export { CITIES, CITY_IDS, isCityId, type CityId } from './cities'

/** Abstand Hausfront → Straßenkante in Metern (Stufe/Vorplatz). */
const setback = 8
type Rect = [number, number, number, number]

function plotForFloor(floor: Floor): Rect {
  let left = 0, back = 0, right = floor.extent.width / 100, front = floor.extent.height / 100
  for (const point of [...floor.walls.flatMap(w => [w.a, w.b]), ...floor.rooms.flatMap(r => r.polygon)]) {
    left = Math.min(left, point.x / 100)
    right = Math.max(right, point.x / 100)
    back = Math.min(back, point.y / 100)
    front = Math.max(front, point.y / 100)
  }
  return [left - setback, back - setback, right + setback, front + setback]
}

/** Some city ground and water meshes span several blocks outside the near tile. */
function maskPlot(material: THREE.MeshStandardMaterial) {
  if (material.userData.omegaPlot) return
  const uniform = { value: new THREE.Vector4() }
  material.userData.omegaPlot = uniform
  const compile = material.onBeforeCompile.bind(material)
  const cacheKey = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer)
    shader.uniforms.omegaPlot = uniform
    shader.vertexShader = 'varying vec2 omegaXZ;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\nomegaXZ = (modelMatrix * vec4(transformed, 1.0)).xz;')
    shader.fragmentShader = 'varying vec2 omegaXZ; uniform vec4 omegaPlot;\n' + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (all(greaterThan(omegaXZ, omegaPlot.xy)) && all(lessThan(omegaXZ, omegaPlot.zw))) discard;')
  }
  material.customProgramCacheKey = () => cacheKey + '-parcel'
  material.needsUpdate = true
}

interface NearSource {
  original: THREE.BufferGeometry
  index: ArrayLike<number>
  /** Ecken im lokalen (quantisierten) Raum des Meshes, als Float32 */
  pos: Float32Array; nor: Float32Array; uv: Float32Array; col: Float32Array; atl: Float32Array; bid: Uint16Array
  /** x/z jeder Ecke im Stadtrahmen (zum Schneiden) */
  rx: Float32Array; rz: Float32Array
}

interface Prepared {
  root: THREE.Object3D
  near: THREE.Mesh | null
  source: NearSource | null
  table: number[][]
  /** Laternenpositionen [x, z] im Stadtrahmen (citybuild.py). */
  lamps: number[][]
  atlas: THREE.MeshStandardMaterial[]
  water: THREE.MeshStandardMaterial[]
}

const ATLAS_KEY = 'omega-city-atlas-v2'

/** Warmes Fensterlicht (linear) bei voller Nacht. */
const WINDOW_GLOW = new THREE.Color(1.0, 0.62, 0.3).multiplyScalar(2.4)

function patchAtlas(mat: THREE.MeshStandardMaterial) {
  if (mat.userData.omegaPatched) return
  mat.userData.omegaPatched = true
  mat.vertexColors = true
  mat.side = THREE.DoubleSide
  mat.envMapIntensity = 0.25 // Fotofassaden tragen ihr Licht schon; Studio-IBL nur als Hauch
  mat.roughness = 0.95
  mat.metalness = 0
  if (mat.map) {
    mat.map.anisotropy = 8
    mat.map.needsUpdate = true
  }
  // Nachtfenster: Der Atlas trägt im Alpha eine Fenstermaske (citybuild.py,
  // „Fenstermaske für die Nacht"): 1 = Wand, kleiner = beleuchtetes Fenster.
  // `omegaGlow` (Farbe × Stärke) setzt CityModel aus der Tageszeit; am Tag 0.
  const glow = (mat.userData.omegaGlow ??= { value: new THREE.Color(0, 0, 0) }) as { value: THREE.Color }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.omegaGlow = glow
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 _atlas;\nvarying vec4 vOmegaAtlas;\nvarying vec2 vOmegaTile;\nvarying float vOmegaUp;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvOmegaAtlas = _atlas;\nvOmegaTile = uv;\nvOmegaUp = abs(normal.y);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vOmegaAtlas;\nvarying vec2 vOmegaTile;\nvarying float vOmegaUp;\nuniform vec3 omegaGlow;\nfloat omegaWin = 0.0;')
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec2 omegaSize = abs(vOmegaAtlas.zw);
          vec2 omegaT = vOmegaAtlas.z < 0.0 ? fract(vOmegaTile) : clamp(vOmegaTile, 0.0, 1.0);
          vec4 sampledDiffuseColor = textureGrad(map, vOmegaAtlas.xy + omegaT * omegaSize,
            dFdx(vOmegaTile) * omegaSize, dFdy(vOmegaTile) * omegaSize);
          diffuseColor.rgb *= sampledDiffuseColor.rgb;
          omegaWin = 1.0 - sampledDiffuseColor.a;
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += omegaGlow * omegaWin * (1.0 - smoothstep(0.35, 0.6, vOmegaUp));',
      )
  }
  mat.customProgramCacheKey = () => ATLAS_KEY
  mat.needsUpdate = true
}

function extractSource(mesh: THREE.Mesh): NearSource | null {
  const cached = mesh.userData.omegaSource as NearSource | undefined
  if (cached) return cached
  const g = mesh.geometry as THREE.BufferGeometry
  if (!g.index) return null
  const P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv')
  const C = g.getAttribute('color'), A = g.getAttribute('_atlas'), B = g.getAttribute('_bid')
  if (!P || !N || !U || !C || !A || !B) return null
  const n = P.count
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2)
  const col = new Float32Array(n * 3), atl = new Float32Array(n * 4), bid = new Uint16Array(n)
  const rx = new Float32Array(n), rz = new Float32Array(n)
  const v = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i)
    nor[i * 3] = N.getX(i); nor[i * 3 + 1] = N.getY(i); nor[i * 3 + 2] = N.getZ(i)
    uv[i * 2] = U.getX(i); uv[i * 2 + 1] = U.getY(i)
    col[i * 3] = C.getX(i); col[i * 3 + 1] = C.getY(i); col[i * 3 + 2] = C.getZ(i)
    atl[i * 4] = A.getX(i); atl[i * 4 + 1] = A.getY(i); atl[i * 4 + 2] = A.getZ(i); atl[i * 4 + 3] = A.getW(i)
    bid[i] = B.getX(i)
    v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(mesh.matrix)
    rx[i] = v.x; rz[i] = v.z
  }
  const src: NearSource = { original: g, index: g.index.array.slice(), pos, nor, uv, col, atl, bid, rx, rz }
  mesh.userData.omegaSource = src
  return src
}

function prepare(scene: THREE.Object3D): Prepared {
  let near: THREE.Mesh | null = null
  let table: number[][] = []
  let lamps: number[][] = []
  const atlas = new Set<THREE.MeshStandardMaterial>()
  const water: THREE.MeshStandardMaterial[] = []
  scene.traverse((o) => {
    const info = (o.userData as { omegaCity?: { buildings?: number[][]; lamps?: number[][] } }).omegaCity
    if (info?.buildings) table = info.buildings
    if (info?.lamps) lamps = info.lamps
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const mat = m.material as THREE.MeshStandardMaterial
    if (mat.userData?.omegaWater) {
      if (!water.includes(mat)) water.push(mat)
      m.castShadow = false
      m.receiveShadow = true
    } else {
      atlas.add(mat)
      patchAtlas(mat)
      // Nur die Nah-Kachel wirft Schatten — die Schattenkamera reicht ohnehin
      // nur ±40 m weit; ferne Kacheln kosteten sonst nur Draw-Calls.
      m.castShadow = m.name === 'near'
      m.receiveShadow = true
    }
    maskPlot(mat)
    if (m.name === 'near') near = m
    m.matrixAutoUpdate = false
    m.updateMatrix()
  })
  for (const w of water) {
    w.roughness = 0.3
    w.metalness = 0
    w.envMapIntensity = 0.6
  }
  const nearMesh = near as THREE.Mesh | null
  return { root: scene, near: nearMesh, source: nearMesh ? extractSource(nearMesh) : null, table, lamps, atlas: [...atlas], water }
}

// ── Straßenlaternen (Runde 4) ───────────────────────────────────────────────
// Positionen kommen aus citybuild.py (extras.omegaCity.lamps, Stadtrahmen).
// Drei instanzierte Meshes (Mast, Leuchte, Lichtkegel am Boden) = 3 Draw-Calls.
// Kein echtes Licht: der warme Kegel ist eine additive Bodenscheibe, die
// Leuchte strahlt über Bloom. Am Tag aus (Kegel unsichtbar, Leuchte dunkel).
let poolTexture: THREE.CanvasTexture | null = null
function lampPoolTexture() {
  if (poolTexture) return poolTexture
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,190,120,1)'); grd.addColorStop(0.35, 'rgba(255,170,95,0.55)'); grd.addColorStop(1, 'rgba(255,150,80,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128)
  poolTexture = new THREE.CanvasTexture(c); poolTexture.colorSpace = THREE.SRGBColorSpace
  return poolTexture
}

function CityLamps({ lamps, night }: { lamps: number[][]; night: number }) {
  const parts = useMemo(() => {
    const n = lamps.length
    const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 4.0, 8), new THREE.MeshStandardMaterial({ color: '#1d2420', roughness: 0.6, metalness: 0.4 }), n)
    const headMat = new THREE.MeshStandardMaterial({ color: '#2a2a28', roughness: 0.4, emissive: new THREE.Color('#ffb46b'), emissiveIntensity: 0 })
    const head = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.1, 0.42, 6), headMat, n)
    const poolMat = new THREE.MeshBasicMaterial({ map: lampPoolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), poolMat, n)
    const m = new THREE.Matrix4()
    lamps.forEach(([x, z], i) => {
      post.setMatrixAt(i, m.makeTranslation(x, 2.0, z))
      head.setMatrixAt(i, m.makeTranslation(x, 4.15, z))
      pool.setMatrixAt(i, m.makeTranslation(x, 0.05, z))
    })
    post.castShadow = true
    pool.renderOrder = 2
    for (const im of [post, head, pool]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere() }
    return { post, head, pool, headMat, poolMat }
  }, [lamps])
  useEffect(() => {
    parts.headMat.emissiveIntensity = 2.6 * night
    parts.poolMat.opacity = 0.42 * night
    parts.pool.visible = night > 0.02
  }, [parts, night])
  useEffect(() => () => {
    for (const im of [parts.post, parts.head, parts.pool]) { im.geometry.dispose(); (im.material as THREE.Material).dispose() }
  }, [parts])
  if (!lamps.length) return null
  return <group><primitive object={parts.post} /><primitive object={parts.head} /><primitive object={parts.pool} /></group>
}

type CP = { x: number; z: number; w0: number; w1: number; w2: number; idx?: number }
/** Sutherland–Hodgman gegen eine Halbebene f(p) ≥ 0; trägt Baryzentrische Gewichte mit. */
function clipHalf(poly: CP[], f: (p: CP) => number): CP[] {
  const out: CP[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const fa = f(a), fb = f(b)
    if (fa >= 0) out.push(a)
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb)
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, w0: a.w0 + (b.w0 - a.w0) * t, w1: a.w1 + (b.w1 - a.w1) * t, w2: a.w2 + (b.w2 - a.w2) * t })
    }
  }
  return out
}

/** Remove whole neighbouring buildings; clip continuous strips and terrain at the lot edge. */
function clearPlot(p: Prepared, bounds: Rect) {
  const { near, source: src, table } = p
  const [fx0, fz0, fx1, fz1] = bounds
  const gone = new Uint8Array(table.length + 1)
  let removed = 0
  for (const [i, b] of table.entries()) {
    if (!b[5] || b[2] <= fx0 || b[0] >= fx1 || b[3] <= fz0 || b[1] >= fz1) continue
    const width = b[2] - b[0], depth = b[3] - b[1]
    if (width * depth > 6000) continue
    gone[i + 1] = 1
    removed++
  }
  const remaining = table.filter((_, i) => !gone[i + 1])
  if (!near || !src) return { removed: 0, clipped: 0, remaining: table }
  const I = src.index, n0 = src.bid.length
  const outIdx: number[] = []
  const ePos: number[] = [], eNor: number[] = [], eUv: number[] = [], eCol: number[] = [], eAtl: number[] = [], eBid: number[] = []
  let nextV = n0, clipped = 0
  const vtx = (pt: CP, a: number, b: number, c: number, id: number): number => {
    if (pt.idx !== undefined) return pt.idx
    const { w0, w1, w2 } = pt
    for (let k = 0; k < 3; k++) ePos.push(src.pos[a * 3 + k] * w0 + src.pos[b * 3 + k] * w1 + src.pos[c * 3 + k] * w2)
    let nx = src.nor[a * 3] * w0 + src.nor[b * 3] * w1 + src.nor[c * 3] * w2
    let ny = src.nor[a * 3 + 1] * w0 + src.nor[b * 3 + 1] * w1 + src.nor[c * 3 + 1] * w2
    let nz = src.nor[a * 3 + 2] * w0 + src.nor[b * 3 + 2] * w1 + src.nor[c * 3 + 2] * w2
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl
    eNor.push(nx, ny, nz)
    for (let k = 0; k < 2; k++) eUv.push(src.uv[a * 2 + k] * w0 + src.uv[b * 2 + k] * w1 + src.uv[c * 2 + k] * w2)
    for (let k = 0; k < 3; k++) eCol.push(src.col[a * 3 + k] * w0 + src.col[b * 3 + k] * w1 + src.col[c * 3 + k] * w2)
    for (let k = 0; k < 4; k++) eAtl.push(src.atl[a * 4 + k])
    eBid.push(id)
    return nextV++
  }
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2]
    const id = src.bid[a]
    if (id && gone[id]) continue
    const ax = src.rx[a], bx = src.rx[b], cx = src.rx[c], az = src.rz[a], bz = src.rz[b], cz = src.rz[c]
    const minx = Math.min(ax, bx, cx), maxx = Math.max(ax, bx, cx), minz = Math.min(az, bz, cz), maxz = Math.max(az, bz, cz)
    if (maxx <= fx0 || minx >= fx1 || maxz <= fz0 || minz >= fz1) { outIdx.push(a, b, c); continue }
    if (minx >= fx0 && maxx <= fx1 && minz >= fz0 && maxz <= fz1) continue // ganz auf dem Grundstück
    const base: CP[] = [
      { x: ax, z: az, w0: 1, w1: 0, w2: 0, idx: a },
      { x: bx, z: bz, w0: 0, w1: 1, w2: 0, idx: b },
      { x: cx, z: cz, w0: 0, w1: 0, w2: 1, idx: c },
    ]
    const mid = clipHalf(clipHalf(base, (q) => q.x - fx0), (q) => fx1 - q.x)
    const pieces = [
      clipHalf(base, (q) => fx0 - q.x),
      clipHalf(base, (q) => q.x - fx1),
      clipHalf(mid, (q) => fz0 - q.z),
      clipHalf(mid, (q) => q.z - fz1),
    ]
    for (const poly of pieces) {
      if (poly.length < 3) continue
      const ids = poly.map((q) => vtx(q, a, b, c, id))
      for (let k = 1; k + 1 < ids.length; k++) outIdx.push(ids[0], ids[k], ids[k + 1])
    }
    clipped++
  }
  const n1 = nextV
  const pos = new Float32Array(n1 * 3); pos.set(src.pos); pos.set(ePos, n0 * 3)
  const nor = new Float32Array(n1 * 3); nor.set(src.nor); nor.set(eNor, n0 * 3)
  const uv = new Float32Array(n1 * 2); uv.set(src.uv); uv.set(eUv, n0 * 2)
  const col = new Float32Array(n1 * 3); col.set(src.col); col.set(eCol, n0 * 3)
  const atl = new Float32Array(n1 * 4); atl.set(src.atl); atl.set(eAtl, n0 * 4)
  const bid = new Uint16Array(n1); bid.set(src.bid); bid.set(eBid, n0)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('_atlas', new THREE.BufferAttribute(atl, 4))
  geo.setAttribute('_bid', new THREE.BufferAttribute(bid, 1))
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(outIdx), 1))
  geo.boundingBox = src.original.boundingBox ?? (src.original.computeBoundingBox(), src.original.boundingBox)
  geo.boundingSphere = src.original.boundingSphere ?? (src.original.computeBoundingSphere(), src.original.boundingSphere)
  const prev = near.geometry as THREE.BufferGeometry
  near.geometry = geo
  if (prev !== src.original) prev.dispose()
  return { removed, clipped, remaining }
}

export function CityModel({ city, floor, light = false, daylightScale }: {
  city: CityId; floor: Floor; light?: boolean; daylightScale: number
}) {
  const url = light ? CITIES[city].light : CITIES[city].full
  const gltf = useGLTF(url)
  const prepared = useMemo(() => prepare(gltf.scene), [gltf])
  const [left, back, right, front] = plotForFloor(floor)
  const cx = (left + right) / 2
  const width = right - left, depth = front - back
  const lawn = useMemo(() => {
    const texture = grassTexture().clone()
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(width / 4, depth / 4)
    texture.needsUpdate = true
    return texture
  }, [width, depth])
  useEffect(() => () => lawn.dispose(), [lawn])
  const lamps = useMemo(() => prepared.lamps.filter(([x, z]) =>
    x <= -width / 2 || x >= width / 2 || z <= -depth || z >= 0), [prepared, width, depth])

  useLayoutEffect(() => {
    const { removed, clipped, remaining } = clearPlot(prepared, [-width / 2, -depth, width / 2, 0])
    for (const mat of [...prepared.atlas, ...prepared.water]) mat.userData.omegaPlot.value.set(left, back, right, front)
    setCityOccluders(remaining, cx, front, [left, back, right, front])
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__OMEGA_CITY__ = { city, removed, clipped, url, plot: [left, back, right, front] }
    return () => setCityOccluders(null)
  }, [prepared, left, back, right, front, width, depth, cx, city, url])

  // Fenster und Laternen gehen in der Dämmerung an: Tag (1,0) aus, goldene
  // Stunde (0,62) schwach, ab Dämmerung (0,32) praktisch voll — glatt wie exteriorLightScale.
  const k = Math.max(0.08, Math.min(1, daylightScale))
  const tN = Math.min(1, Math.max(0, (0.78 - k) / (0.78 - 0.3)))
  const night = tN * tN * (3 - 2 * tN)
  // Nachts dunkelt die Stadt mit der übrigen Außenwelt ab (gleicher Faktor wie die Nachbarschaft).
  useEffect(() => {
    for (const m of prepared.atlas) {
      m.color.setScalar(k)
      const g = m.userData.omegaGlow as { value: THREE.Color } | undefined
      g?.value.copy(WINDOW_GLOW).multiplyScalar(night)
    }
    for (const w of prepared.water) w.color.setRGB(0.03 * k + 0.012, 0.045 * k + 0.014, 0.05 * k + 0.016)
  }, [prepared, k, night])

  return <>
    <mesh position={[cx, -0.135, (back + front) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[width, depth]} />
      <meshStandardMaterial map={lawn} color={new THREE.Color().setScalar(k)} roughness={1} />
    </mesh>
    <group position={[cx, -0.15, front]}>
      <primitive object={prepared.root} position={[0, 0, 0]} />
      <CityLamps lamps={lamps} night={night} />
    </group>
  </>
}
