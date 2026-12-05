/**
 * Katalog-Fotostudio (Claude, Runde 8 · EPIC E4) — nur im Dev-Server unter /lab/katalog.
 *
 * Rendert ein Möbel mit genau den Bauteilen der 3D-Ansicht (`CatalogPiece`: GLB oder
 * prozedurales Modell, dieselben Materialien) vor transparentem Grund: Studiolicht
 * (RoomEnvironment + Führungslicht mit Schatten), Schattenfänger und Kontaktschatten,
 * ¾-Ansicht von vorn links. Das Bild wird auf die Silhouette zugeschnitten und mittig
 * in ein Quadrat gesetzt, damit alle Kacheln gleich wirken.
 *
 *   window.__thumbIds          → alle Möbel-IDs aus FURNITURE
 *   window.__thumb(id, 256)    → data:image/webp bzw. data:image/png
 *
 * Benutzt von `_claude/tools/catalog-wk.cjs` (omega-shot, kein Fenster).
 */
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { ContactShadows } from '@react-three/drei'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { CatalogPiece } from '@/components/3d/ThreeDView'
import { FURNITURE } from '@/data/furniture'
import { hasModel } from '@/assets/modelRegistry'

declare global {
  interface Window { __thumb?: (id: string, size?: number) => Promise<string>; __thumbIds?: string[] }
}

const RES = 640
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const frames = (n: number) => new Promise<void>((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) })
/** ¾-Ansicht von vorn links, gut 30° von oben (Front der Möbel zeigt nach +Z). */
const DIR = new THREE.Vector3(-0.8, 0.66, 1).normalize()

function Environment() {
  const { gl, scene } = useThree()
  useLayoutEffect(() => {
    const pm = new THREE.PMREMGenerator(gl)
    const tex = pm.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = tex
    scene.environmentIntensity = 0.7
    return () => { scene.environment = null; tex.dispose(); pm.dispose() }
  }, [gl, scene])
  return null
}

function fitCamera(cam: THREE.PerspectiveCamera, box: THREE.Box3) {
  const c = box.getCenter(new THREE.Vector3())
  const corners = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(
    i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z))
  let d = box.getSize(new THREE.Vector3()).length() * 1.8 + 0.4
  for (let k = 0; k < 5; k++) {
    cam.position.copy(c).addScaledVector(DIR, d)
    cam.lookAt(c)
    cam.near = Math.max(0.01, d / 60); cam.far = d * 12
    cam.updateMatrixWorld(); cam.updateProjectionMatrix()
    let m = 0
    for (const p of corners) { const q = p.clone().project(cam); m = Math.max(m, Math.abs(q.x), Math.abs(q.y)) }
    d *= m / 0.8
  }
}

/** Silhouette (Alpha > 10) suchen, zuschneiden, mittig mit Rand ins Quadrat setzen. */
function cropToSquare(src: HTMLCanvasElement, size: number): string {
  const W = src.width, H = src.height
  const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H
  const t = tmp.getContext('2d')!
  t.drawImage(src, 0, 0)
  const px = t.getImageData(0, 0, W, H).data
  let x0 = W, y0 = H, x1 = -1, y1 = -1
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (px[(y * W + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  }
  const out = document.createElement('canvas'); out.width = size; out.height = size
  const o = out.getContext('2d')!
  o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high'
  if (x1 >= x0 && y1 >= y0) {
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1
    const s = (size * 0.86) / Math.max(bw, bh)
    const dw = bw * s, dh = bh * s
    o.drawImage(tmp, x0, y0, bw, bh, (size - dw) / 2, (size - dh) / 2, dw, dh)
  }
  const webp = out.toDataURL('image/webp', 0.88)
  return webp.startsWith('data:image/webp') ? webp : out.toDataURL('image/png')
}

function Api({ setId, piece, light, shadow, ground }: {
  setId: (id: string) => void
  piece: RefObject<THREE.Group>
  light: RefObject<THREE.DirectionalLight>
  shadow: (s: number) => void
  ground: (on: boolean) => void
}) {
  const { gl, camera, invalidate } = useThree()
  useEffect(() => {
    window.__thumbIds = [...new Set(FURNITURE.map((f) => f.id))]
    window.__thumb = async (id: string, size = 256) => {
      setId(id)
      await frames(3)
      await wait(hasModel(id) ? 1500 : 300)
      await frames(2)
      const g = piece.current
      if (!g) throw Error('kein Modell: ' + id)
      g.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(g, true)
      if (box.isEmpty()) throw Error('leer: ' + id)
      const sz = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3())
      const s = Math.max(sz.x, sz.y, sz.z, 0.3)
      const L = light.current
      if (L) {
        L.position.set(c.x - 1.6 * s - 0.6, c.y + 2.6 * s + 1, c.z + 1.9 * s + 0.6)
        L.target.position.copy(c); L.target.updateMatrixWorld()
        const cam = L.shadow.camera
        cam.left = cam.bottom = -1.4 * s - 0.3; cam.right = cam.top = 1.4 * s + 0.3
        cam.near = 0.1; cam.far = 8 * s + 6; cam.updateProjectionMatrix()
        L.shadow.needsUpdate = true
      }
      shadow(Math.max(sz.x, sz.z) * 1.9 + 0.6)
      // Wandobjekte (Bilder, Spiegel, Bildschirme) hängen frei — ohne Bodenschatten weit darunter.
      ground(box.min.y < 0.25)
      fitCamera(camera as THREE.PerspectiveCamera, box)
      invalidate()
      await frames(6)
      return cropToSquare(gl.domElement, size)
    }
    return () => { delete window.__thumb }
  }, [gl, camera, invalidate, setId, piece, light, shadow, ground])
  return null
}

export default function CatalogStudio() {
  const [id, setId] = useState(() => new URLSearchParams(location.search).get('id') ?? 'sofa-3seat')
  const [shadowScale, setShadowScale] = useState(3)
  const [onGround, setOnGround] = useState(true)
  const piece = useRef<THREE.Group>(null)
  const light = useRef<THREE.DirectionalLight>(null)
  return (
    <div style={{ width: RES, height: RES, background: 'transparent' }}>
      <Canvas
        dpr={1}
        shadows="soft"
        style={{ width: RES, height: RES }}
        camera={{ fov: 26, position: [-3, 2.5, 4] }}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
        onCreated={({ gl }) => { gl.setClearColor(0x000000, 0); gl.toneMappingExposure = 1.02 }}
      >
        <Environment />
        <hemisphereLight args={['#f4f1ea', '#5a5650', 0.35]} />
        <directionalLight
          ref={light}
          intensity={2.1}
          color="#fff6ea"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
        />
        <directionalLight position={[4, 2.2, -1.5]} intensity={0.55} color="#dfe8ff" />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow visible={onGround}>
          <planeGeometry args={[40, 40]} />
          <shadowMaterial opacity={0.2} />
        </mesh>
        {onGround && <ContactShadows position={[0, 0.002, 0]} scale={shadowScale} blur={2.2} opacity={0.5} far={1.1} resolution={512} color="#1b1712" />}
        <group ref={piece} key={id}>
          <Suspense fallback={null}>
            <CatalogPiece id={id} />
          </Suspense>
        </group>
        <Api setId={setId} piece={piece} light={light} shadow={setShadowScale} ground={setOnGround} />
      </Canvas>
    </div>
  )
}
