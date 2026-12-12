/**
 * textures.ts — v15 procedural PBR textures.
 *
 * Generates all material textures for the 3D view directly in the browser
 * via the Canvas API. No external image assets are bundled — keeps the JS
 * payload small and lets us tune colours/patterns without uploading files.
 *
 * Textures are created LAZILY on first call to `getTextures()` and then
 * cached for the lifetime of the page. The first call costs ~300-500 ms
 * on a desktop browser (mostly in `heightToNormal` for the parquet); this
 * is hidden behind the 3D-view loading spinner.
 *
 * Each material gets:
 *   - colour map  (sRGB)
 *   - normal map  (linear; derived from a height field via Sobel)
 * where it adds visual value.
 *
 * The `makeTex(canvas, repeat, srgb)` helper wraps a finished canvas into
 * a `THREE.CanvasTexture` with the right colour-space and repeat settings.
 */

import * as THREE from 'three'

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

const SIZE = 256          // default texture size
const SIZE_LARGE = 512    // for floor parquet (more plank detail)

function makeCanvas(size = SIZE): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  // The normal and roughness passes read back each material's height map.
  c.getContext('2d', { willReadFrequently: true })
  return c
}

/** Seeded PRNG (mulberry32) — deterministic textures across reloads. */
function rng(seed: number) {
  let s = seed | 0
  return function () {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Convert a grayscale height-map canvas into a normal-map canvas via Sobel. */
function heightToNormal(heightCanvas: HTMLCanvasElement, strength = 1.0): HTMLCanvasElement {
  const w = heightCanvas.width, h = heightCanvas.height
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h)
  const out = makeCanvas(w)
  if (out.height !== h) out.height = h
  const dstCtx = out.getContext('2d')!
  const dst = dstCtx.createImageData(w, h)
  const get = (x: number, y: number) => {
    x = ((x % w) + w) % w
    y = ((y % h) + h) % h
    return src.data[(y * w + x) * 4] / 255
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Sobel-light gradient
      const dx = get(x + 1, y) - get(x - 1, y)
      const dy = get(x, y + 1) - get(x, y - 1)
      const nx = -dx * strength
      const ny = -dy * strength
      const nz = 1
      const len = Math.hypot(nx, ny, nz) || 1
      const i = (y * w + x) * 4
      dst.data[i    ] = ((nx / len) * 0.5 + 0.5) * 255
      dst.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255
      dst.data[i + 2] = ((nz / len) * 0.5 + 0.5) * 255
      dst.data[i + 3] = 255
    }
  }
  dstCtx.putImageData(dst, 0, 0)
  return out
}

/**
 * Derive a roughness map from an existing height map — for free (no new noise).
 * Raised relief (grain ridges, polished high spots) reads slightly glossier than
 * recesses, so the green channel dips where the surface is high. The map only
 * scales the material's base roughness DOWN (values stay ≤ 1), giving subtle
 * spatial breakup of specular/reflections — "no flat surfaces" — at the cost of
 * one extra texture sample (not per-light, so cheap). `variation` ∈ 0..1 sets
 * the depth of the effect.
 */
/**
 * Höhenkarte → Rauheitskarte.
 *
 * `normalise` streckt den Wertebereich der Vorlage vorher auf 0…1.
 *
 * Das ist notwendig, sobald die Vorlage keine echte Höhenkarte ist, sondern
 * die **Farbkarte** — was hier für mehrere Stoffe der Fall ist, weil ihre
 * Luminanz der Webstruktur folgt. Ohne Streckung bekommt ein dunkles Material
 * fast keine Rauheitsvariation: schwarzes Leder liegt bei Luminanz 0,15, der
 * abgeleitete Bereich wäre 0,97…1,0 und damit praktisch konstant. Genau das
 * Material, das von wechselndem Glanz am meisten lebt — die Ledernarbe ist in
 * der Tiefe matt und auf der Erhebung satiniert —, bekäme also am wenigsten.
 * Mit Streckung zählt die Struktur und nicht die Grundhelligkeit.
 */
function heightToRoughness(
  heightCanvas: HTMLCanvasElement,
  variation = 0.2,
  normalise = false,
): HTMLCanvasElement {
  const w = heightCanvas.width, h = heightCanvas.height
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h)
  const out = makeCanvas(w)
  if (out.height !== h) out.height = h
  const dstCtx = out.getContext('2d')!
  const dst = dstCtx.createImageData(w, h)
  const k = Math.max(0, Math.min(1, variation))

  let lo = 0, span = 255
  if (normalise) {
    let min = 255, max = 0
    for (let p = 0; p < w * h; p++) {
      const v = src.data[p * 4]
      if (v < min) min = v
      if (v > max) max = v
    }
    // Unter acht Stufen Unterschied ist die Vorlage strukturlos; strecken würde
    // dann nur das Rauschen der Zeichenroutine verstärken.
    if (max - min >= 8) { lo = min; span = max - min }
  }

  for (let p = 0; p < w * h; p++) {
    const height = Math.max(0, Math.min(1, (src.data[p * 4] - lo) / span))
    const g = Math.round((1 - k * height) * 255)
    const i = p * 4
    dst.data[i] = dst.data[i + 1] = dst.data[i + 2] = g
    dst.data[i + 3] = 255
  }
  dstCtx.putImageData(dst, 0, 0)
  return out
}

/** Public helper: wrap a canvas into a THREE.CanvasTexture. */
export function makeTex(
  canvas: HTMLCanvasElement,
  repeat: [number, number] = [1, 1],
  srgb = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat[0], repeat[1])
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  // Anisotropic filtering keeps tiled surfaces (floors/walls) crisp at the
  // grazing angles they are almost always viewed at. three clamps this to the
  // GPU's getMaxAnisotropy() at upload, so 16 is safe on mobile (auto-reduced).
  tex.anisotropy = 16
  tex.needsUpdate = true
  return tex
}

// ─────────────────────────────────────────────────────────────────────
// Wood — colour + height (oak / walnut variations via base palette)
// ─────────────────────────────────────────────────────────────────────

interface WoodPalette { base: string; dark: string; highlight: string }

function drawWoodColor(palette: WoodPalette, seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)

  // Base
  ctx.fillStyle = palette.base
  ctx.fillRect(0, 0, SIZE, SIZE)

  // Long undulating grain bands (vertical)
  for (let x = 0; x < SIZE; x++) {
    const n = Math.sin(x * 0.05 + r() * 6) * 4 + Math.sin(x * 0.013 + r() * 6) * 12
    const stripe = (Math.sin((x + n) * 0.22) * 0.5 + 0.5)
    ctx.fillStyle = `rgba(0,0,0,${(stripe * 0.32).toFixed(3)})`
    ctx.fillRect(x, 0, 1, SIZE)
  }

  // Fine grain lines, slightly curved
  ctx.lineWidth = 0.6
  for (let i = 0; i < 240; i++) {
    const x = r() * SIZE
    const len = SIZE * (0.5 + r() * 0.6)
    const yStart = -10 + r() * 20
    ctx.strokeStyle = `rgba(40,28,16,${(0.05 + r() * 0.18).toFixed(3)})`
    ctx.beginPath()
    ctx.moveTo(x + (r() - 0.5) * 4, yStart)
    ctx.bezierCurveTo(
      x + (r() - 0.5) * 8, SIZE * 0.3,
      x + (r() - 0.5) * 8, SIZE * 0.7,
      x + (r() - 0.5) * 4, yStart + len,
    )
    ctx.stroke()
  }

  // Occasional knots
  for (let i = 0; i < 5; i++) {
    if (r() > 0.55) continue
    const kx = r() * SIZE
    const ky = r() * SIZE
    const kr = 4 + r() * 8
    const g1 = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr * 1.5)
    g1.addColorStop(0, 'rgba(40,20,10,0.85)')
    g1.addColorStop(1, 'rgba(40,20,10,0)')
    ctx.fillStyle = g1
    ctx.beginPath()
    ctx.ellipse(kx, ky, kr, kr * 0.6, r() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
    const g2 = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr * 0.5)
    g2.addColorStop(0, 'rgba(20,10,5,0.95)')
    g2.addColorStop(1, 'rgba(20,10,5,0)')
    ctx.fillStyle = g2
    ctx.beginPath()
    ctx.ellipse(kx, ky, kr * 0.45, kr * 0.25, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // Subtle warm highlights
  for (let i = 0; i < 30; i++) {
    const x = r() * SIZE
    const y = r() * SIZE
    ctx.fillStyle = palette.highlight
    ctx.globalAlpha = 0.04 + r() * 0.06
    ctx.fillRect(x, y - 1, 30, 2)
  }
  ctx.globalAlpha = 1

  return c
}

function drawWoodHeight(seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let x = 0; x < SIZE; x++) {
    const n = Math.sin(x * 0.05 + r() * 6) * 4 + Math.sin(x * 0.013 + r() * 6) * 12
    const stripe = (Math.sin((x + n) * 0.22) * 0.5 + 0.5)
    const v = Math.round(128 + stripe * 70 - 35)
    ctx.fillStyle = `rgb(${v},${v},${v})`
    ctx.fillRect(x, 0, 1, SIZE)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Fabric (sofa upholstery) — woven cross-hatch
// ─────────────────────────────────────────────────────────────────────

function drawFabric(color: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, SIZE, SIZE)

  // Diagonal weave hashes
  ctx.lineWidth = 0.7
  for (let i = 0; i < SIZE * 4; i++) {
    const x = r() * SIZE
    const y = r() * SIZE
    const dark = r() < 0.5
    ctx.strokeStyle = dark
      ? `rgba(0,0,0,${(0.15 + r() * 0.20).toFixed(3)})`
      : `rgba(255,255,255,${(0.10 + r() * 0.15).toFixed(3)})`
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 3, y + 3)
    ctx.stroke()
  }
  // Subtle dust speckles
  for (let i = 0; i < 1200; i++) {
    const x = r() * SIZE, y = r() * SIZE
    ctx.fillStyle = `rgba(0,0,0,${(r() * 0.07).toFixed(3)})`
    ctx.fillRect(x, y, 1, 1)
  }
  return c
}

function drawFabricHeight(seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < (SIZE * SIZE) / 6; i++) {
    const x = r() * SIZE, y = r() * SIZE
    ctx.fillStyle = `rgba(255,255,255,${(0.3 + r() * 0.4).toFixed(3)})`
    ctx.fillRect(x, y, 1, 1)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Linen / bedding — soft horizontal/vertical lines
// ─────────────────────────────────────────────────────────────────────

function drawLinen(color: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.lineWidth = 0.5
  for (let i = 0; i < SIZE * 1.5; i++) {
    const y = r() * SIZE
    ctx.strokeStyle = `rgba(0,0,0,${(r() * 0.08).toFixed(3)})`
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(SIZE, y); ctx.stroke()
  }
  for (let i = 0; i < SIZE * 1.5; i++) {
    const x = r() * SIZE
    ctx.strokeStyle = `rgba(0,0,0,${(r() * 0.06).toFixed(3)})`
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, SIZE); ctx.stroke()
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Marble — cloudy with veins
// ─────────────────────────────────────────────────────────────────────

function drawMarble(seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#f1ece2'
  ctx.fillRect(0, 0, SIZE, SIZE)
  // Cloudy variation
  for (let i = 0; i < 80; i++) {
    const x = r() * SIZE, y = r() * SIZE
    const rad = 30 + r() * 80
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, `rgba(180,170,150,${(r() * 0.10).toFixed(3)})`)
    g.addColorStop(1, 'rgba(180,170,150,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
  }
  // Veins
  for (let v = 0; v < 6; v++) {
    ctx.lineWidth = 0.5 + r() * 1.0
    ctx.strokeStyle = `rgba(60,50,40,${(0.18 + r() * 0.18).toFixed(3)})`
    ctx.beginPath()
    let x = r() * SIZE, y = r() * SIZE
    ctx.moveTo(x, y)
    for (let s = 0; s < 30; s++) {
      x += (r() - 0.5) * 30
      y += (r() - 0.5) * 30
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Brushed metal (anisotropic vertical streaks)
// ─────────────────────────────────────────────────────────────────────

function drawBrushedMetal(color: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.lineWidth = 0.5
  for (let i = 0; i < SIZE * 6; i++) {
    const x = r() * SIZE
    const dark = r() < 0.5
    ctx.strokeStyle = dark
      ? `rgba(0,0,0,${(0.04 + r() * 0.10).toFixed(3)})`
      : `rgba(255,255,255,${(0.04 + r() * 0.12).toFixed(3)})`
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, SIZE); ctx.stroke()
  }
  return c
}

function drawBrushedMetalHeight(seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < SIZE * 6; i++) {
    const x = r() * SIZE
    const v = Math.round(100 + r() * 80)
    ctx.strokeStyle = `rgba(${v},${v},${v},0.6)`
    ctx.lineWidth = 0.5
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, SIZE); ctx.stroke()
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Parquet floor — staggered planks with grain
// ─────────────────────────────────────────────────────────────────────

// Dielen (Claude, Runde 7): 16 Reihen à 32 px, je Reihe zwei Dielen mit
// versetzten Stößen; die Reihe ist in sich periodisch (Summe = Kachelbreite),
// damit an der Kachelkante keine Fuge entsteht. Bei 14 cm Dielenbreite ist
// eine Diele 1,0–1,25 m lang (≈ 8 : 1) — vorher waren es 1–2 : 1 „Ziegel".
const PLANK_H = 32
const PLANK_STAGGER = [0, 0.62, 0.27, 0.81, 0.45, 0.13, 0.7, 0.36, 0.92, 0.55, 0.2, 0.74, 0.08, 0.49, 0.86, 0.31]
const PLANK_SPLIT = [256, 224, 288, 240, 272, 232, 280, 248]

// Plank base tones. Oak = a natural, lightly warm oak; walnut = a deeper,
// richer brown that reads like the reference archviz floors. Only the colour map
// changes between them — the plank normal/roughness (height-derived) is shared.
interface PlankTone { r: number; g: number; b: number }
const PLANK_OAK: PlankTone = { r: 168, g: 127, b: 88 }
const PLANK_WALNUT: PlankTone = { r: 92, g: 61, b: 42 }

/** Dielen einer Kachel: [x, Reihe, Länge] — x kann über die Kante laufen (wird umgebrochen). */
function plankLayout(): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  const rows = SIZE_LARGE / PLANK_H
  for (let row = 0; row < rows; row++) {
    const x0 = Math.round(PLANK_STAGGER[row % PLANK_STAGGER.length] * SIZE_LARGE)
    const l1 = PLANK_SPLIT[row % PLANK_SPLIT.length]
    out.push([x0, row, l1], [x0 + l1, row, SIZE_LARGE - l1])
  }
  return out
}
/** Zeichnet ein Rechteck periodisch (Teil rechts über die Kante erscheint links). */
function wrapRect(fn: (x: number) => void, x: number, len: number) {
  const xs = ((x % SIZE_LARGE) + SIZE_LARGE) % SIZE_LARGE
  fn(xs)
  if (xs + len > SIZE_LARGE) fn(xs - SIZE_LARGE)
}

function drawParquet(seed: number, tone: PlankTone = PLANK_OAK): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  for (const [px, row, segW] of plankLayout()) {
    // Nur die Helligkeit streut (gleicher Holzton, kein Flickenteppich).
    const dl = 1 + (r() - 0.5) * 0.2
    const fill = `rgb(${Math.round(tone.r * dl)},${Math.round(tone.g * dl)},${Math.round(tone.b * dl)})`
    const grain: Array<[number, number, number, number, number]> = []
    for (let i = 0; i < segW * 0.5; i++) grain.push([r() * segW, r() * PLANK_H, 10 + r() * 34, (r() - 0.5) * 1.2, 0.04 + r() * 0.1])
    wrapRect((x) => {
      const y = row * PLANK_H
      ctx.fillStyle = fill
      ctx.fillRect(x, y, segW, PLANK_H)
      ctx.lineWidth = 0.7
      for (const [gx, gy, gl, dy, a] of grain) {
        ctx.strokeStyle = `rgba(40,25,15,${a.toFixed(3)})`
        ctx.beginPath(); ctx.moveTo(x + gx, y + gy); ctx.lineTo(x + gx + gl, y + gy + dy); ctx.stroke()
      }
      ctx.strokeStyle = 'rgba(30,18,10,0.5)'
      ctx.lineWidth = 1
      ctx.strokeRect(x + 0.5, y + 0.5, segW - 1, PLANK_H - 1)
      ctx.strokeStyle = 'rgba(255,240,210,0.08)'
      ctx.beginPath(); ctx.moveTo(x + 1, y + 1); ctx.lineTo(x + segW - 1, y + 1); ctx.stroke()
    }, px, segW)
  }
  return c
}

function drawParquetHeight(): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  ctx.strokeStyle = '#404040'
  ctx.lineWidth = 1
  for (const [px, row, segW] of plankLayout()) {
    wrapRect((x) => ctx.strokeRect(x + 0.5, row * PLANK_H + 0.5, segW - 1, PLANK_H - 1), px, segW)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Fischgrätparkett Eiche (Claude, Runde 7)
//
// Echtes Fischgrät aus Stäben L × w (L = 6 w) unter ±45°. Achsparallel bildet
// das Muster eine Treppe (Schritt (w, w)) aus Paaren liegender und stehender
// Stäbe; die Treppen wiederholen sich um (L, −L). Um 45° gedreht werden daraus
// die Gittervektoren (0, w√2) und (L√2, 0) — die Kachel S = 2·L√2 ist damit in
// beiden Richtungen nahtlos. Farbe und Maserung hängen nur von der Klasse des
// Stabs ab (n mod 12, m mod 2), damit angeschnittene Stäbe am Kachelrand auf
// der Gegenseite genau weiterlaufen. Wird nur erzeugt, wenn ein Raum das
// Material nutzt (kein IndexedDB-Cache nötig, ~60 ms).
// ─────────────────────────────────────────────────────────────────────

/** Stabbreite 9 cm → eine Kachel deckt 2 · 6 · 0,09 · √2 ≈ 1,53 m ab. */
export const HERRINGBONE_TILE_M = 2 * 6 * 0.09 * Math.SQRT2
let herringboneCache: { color: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement } | null = null

export function getHerringbone(): { color: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement } {
  if (herringboneCache) return herringboneCache
  const S = 1024, K = 6, PH = 2
  const L = S / (PH * Math.SQRT2), w = L / K
  const color = makeCanvas(S), height = makeCanvas(S), rough = makeCanvas(S)
  const cx = color.getContext('2d')!, hx = height.getContext('2d')!, rx = rough.getContext('2d')!
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S)
  rx.fillStyle = 'rgb(150,150,150)'; rx.fillRect(0, 0, S, S)
  for (const ctx of [cx, hx, rx]) { ctx.save(); ctx.translate(S / 2, S / 2); ctx.rotate(Math.PI / 4) }
  const mod = (a: number, b: number) => ((a % b) + b) % b
  const reach = S * 0.75 + L
  for (let m = -6; m <= 6; m++) {
    for (let n = -48; n <= 48; n++) {
      const ox = n * w + m * L, oy = n * w - m * L
      const bricks: Array<[number, number, number, number, boolean]> = [[ox, oy, L, w, true], [ox + L, oy + w - L, w, L, false]]
      for (const [x, y, bw, bh, horiz] of bricks) {
        if (Math.hypot(x + bw / 2, y + bh / 2) > reach) continue
        const r = rng(1 + mod(n, K * PH) * 7 + mod(m, PH) * 131 + (horiz ? 0 : 3001))
        // Natur-Eiche: nur die Helligkeit streut stark, der Farbton wenig (kein Flickenteppich).
        const dl = 1 + (r() - 0.5) * 0.26, warm = (r() - 0.5) * 12
        // Runde 9: „Eiche Natur“ wie im Zielbild (184/139/94 war zu dunkel, 203/161/114 im Studiolicht zu gelb).
        cx.fillStyle = `rgb(${Math.round(194 * dl + warm)},${Math.round(146 * dl + warm * 0.6)},${Math.round(100 * dl)})`
        cx.fillRect(x, y, bw, bh)
        // Maserung längs des Stabs, leicht gewellt
        const len = horiz ? bw : bh, thick = horiz ? bh : bw
        const lines = 10 + Math.floor(r() * 8)
        for (let i = 0; i < lines; i++) {
          const t = 2 + r() * (thick - 4), j1 = (r() - 0.5) * 3, j2 = (r() - 0.5) * 3, j3 = (r() - 0.5) * 2
          cx.strokeStyle = `rgba(92,58,30,${(0.05 + r() * 0.11).toFixed(3)})`
          cx.lineWidth = 0.6 + r() * 1.1
          cx.beginPath()
          if (horiz) { cx.moveTo(x, y + t); cx.bezierCurveTo(x + len * 0.33, y + t + j1, x + len * 0.66, y + t + j2, x + len, y + t + j3) }
          else { cx.moveTo(x + t, y); cx.bezierCurveTo(x + t + j1, y + len * 0.33, x + t + j2, y + len * 0.66, x + t + j3, y + len) }
          cx.stroke()
        }
        // gelegentlich ein Ast
        if (r() < 0.18) {
          const kx = horiz ? x + r() * bw : x + bw * (0.3 + r() * 0.4), ky = horiz ? y + bh * (0.3 + r() * 0.4) : y + r() * bh
          cx.fillStyle = 'rgba(90,56,28,0.35)'
          cx.beginPath(); cx.ellipse(kx, ky, horiz ? 5 : 2.2, horiz ? 2.2 : 5, 0, 0, Math.PI * 2); cx.fill()
        }
        // Fugen: dunkle Kante in Farbe, Rille in der Höhe, rauer in der Rauheit
        cx.strokeStyle = 'rgba(70,44,22,0.42)'; cx.lineWidth = 1.2; cx.strokeRect(x + 0.6, y + 0.6, bw - 1.2, bh - 1.2)
        const hv = 128 + Math.round((r() - 0.5) * 14)
        hx.fillStyle = `rgb(${hv},${hv},${hv})`; hx.fillRect(x, y, bw, bh)
        hx.strokeStyle = '#303030'; hx.lineWidth = 2; hx.strokeRect(x + 1, y + 1, bw - 2, bh - 2)
        const rv = 140 + Math.round((r() - 0.5) * 30)
        rx.fillStyle = `rgb(${rv},${rv},${rv})`; rx.fillRect(x, y, bw, bh)
        rx.strokeStyle = 'rgb(225,225,225)'; rx.lineWidth = 2; rx.strokeRect(x + 1, y + 1, bw - 2, bh - 2)
      }
    }
  }
  for (const ctx of [cx, hx, rx]) ctx.restore()
  herringboneCache = { color, normal: heightToNormal(height, 1.6), rough }
  return herringboneCache
}

// ─────────────────────────────────────────────────────────────────────
// Rug — wool dots (legacy basic)
// ─────────────────────────────────────────────────────────────────────

function drawRug(color: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < (SIZE * SIZE) / 5; i++) {
    const x = r() * SIZE, y = r() * SIZE
    const dark = r() < 0.5
    ctx.fillStyle = dark
      ? `rgba(0,0,0,${(0.10 + r() * 0.20).toFixed(3)})`
      : `rgba(255,240,200,${(r() * 0.15).toFixed(3)})`
    ctx.fillRect(x, y, 1, 1)
  }
  for (let i = 0; i < SIZE * 4; i++) {
    const x = r() * SIZE, y = r() * SIZE
    ctx.fillStyle = `rgba(0,0,0,${(0.04 + r() * 0.08).toFixed(3)})`
    ctx.fillRect(x, y, 2, 1)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Premium wool rug — directional fibers, color variation, soft border
// (used in v16 to replace the old flat rug + fix flickering)
// ─────────────────────────────────────────────────────────────────────

interface RugPalette { base: string; dark: string; highlight: string; accent: string }

function drawRugWoolColor(palette: RugPalette, seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = palette.base
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  // Soft cloud variation underneath
  for (let i = 0; i < 80; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    const rad = 60 + r() * 120
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    const useDark = r() < 0.5
    g.addColorStop(0, useDark
      ? `rgba(0,0,0,${(0.04 + r() * 0.06).toFixed(3)})`
      : `rgba(255,255,255,${(0.03 + r() * 0.05).toFixed(3)})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
  }
  // Directional fiber strokes — short oriented dashes
  ctx.lineCap = 'round'
  for (let i = 0; i < SIZE_LARGE * 12; i++) {
    const x = r() * SIZE_LARGE
    const y = r() * SIZE_LARGE
    const len = 2 + r() * 4
    const ang = (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.4
    const dx = Math.cos(ang) * len
    const dy = Math.sin(ang) * len
    const dark = r() < 0.55
    ctx.strokeStyle = dark
      ? `rgba(0,0,0,${(0.10 + r() * 0.18).toFixed(3)})`
      : `rgba(255,250,235,${(0.05 + r() * 0.12).toFixed(3)})`
    ctx.lineWidth = 0.6 + r() * 0.4
    ctx.beginPath()
    ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy)
    ctx.stroke()
  }
  // Sparse accent fiber sparkles
  for (let i = 0; i < 200; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    ctx.fillStyle = palette.accent
    ctx.globalAlpha = 0.15 + r() * 0.20
    ctx.fillRect(x, y, 1, 1)
  }
  ctx.globalAlpha = 1
  return c
}

function drawRugWoolHeight(seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#7c7c7c'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  // High-frequency fiber bumps
  for (let i = 0; i < SIZE_LARGE * 14; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    const len = 2 + r() * 4
    const ang = (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.4
    ctx.strokeStyle = `rgba(255,255,255,${(0.20 + r() * 0.40).toFixed(3)})`
    ctx.lineWidth = 1
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }
  // Random tufts
  for (let i = 0; i < 1500; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    ctx.fillStyle = `rgba(0,0,0,${(0.10 + r() * 0.20).toFixed(3)})`
    ctx.fillRect(x, y, 2, 2)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Vinyl plank — modern wide-plank vinyl (light + dark variants)
// ─────────────────────────────────────────────────────────────────────

interface VinylPalette {
  baseR: number; baseG: number; baseB: number
  variation: number       // ± per channel
  grainDarkAlpha: number
  highlight: string
  border: string
}

function drawVinylPlank(palette: VinylPalette, seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  // Vinyl planks are wider than parquet → fewer rows but longer planks
  const rowH = 96
  // Per-row plank widths
  const widths = [240, 320, 280, 360, 220, 300]
  let segIdx = 0
  for (let row = 0; row < SIZE_LARGE / rowH; row++) {
    let x = -((row * 73) % 220)
    while (x < SIZE_LARGE) {
      const w = widths[segIdx % widths.length]
      segIdx++
      // Color variation per plank
      // Per-plank variation as a single LUMINANCE delta (same on R/G/B), so
      // planks differ in brightness, not hue — independent channel shifts looked
      // like a pastel "rainbow floor", which reads cheap/dated.
      const dl = (r() - 0.5) * 2 * palette.variation
      const cr = Math.max(0, Math.min(255, palette.baseR + dl | 0))
      const cg = Math.max(0, Math.min(255, palette.baseG + dl | 0))
      const cb = Math.max(0, Math.min(255, palette.baseB + dl | 0))
      // Subtle vertical gradient on each plank for depth
      const grad = ctx.createLinearGradient(0, row * rowH, 0, (row + 1) * rowH)
      grad.addColorStop(0,   `rgba(${Math.min(255, cr + 12)},${Math.min(255, cg + 12)},${Math.min(255, cb + 12)},1)`)
      grad.addColorStop(0.5, `rgb(${cr},${cg},${cb})`)
      grad.addColorStop(1,   `rgba(${Math.max(0, cr - 8)},${Math.max(0, cg - 8)},${Math.max(0, cb - 8)},1)`)
      ctx.fillStyle = grad
      ctx.fillRect(x, row * rowH, w, rowH)
      // Long fine grain lines (vinyl emulates wood)
      for (let i = 0; i < w * 0.25; i++) {
        const gx = x + r() * w
        const gy = row * rowH + r() * rowH
        const gl = 30 + r() * 80
        ctx.strokeStyle = `rgba(30,20,10,${(palette.grainDarkAlpha * (0.4 + r() * 0.6)).toFixed(3)})`
        ctx.lineWidth = 0.5 + r() * 0.4
        ctx.beginPath()
        ctx.moveTo(gx, gy)
        ctx.lineTo(gx + gl + r() * 20, gy + (r() - 0.5) * 1.0)
        ctx.stroke()
      }
      // Plank edge — subtle, NOT a hard black line (modern vinyl has tight seams)
      ctx.strokeStyle = palette.border
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(x + w, row * rowH)
      ctx.lineTo(x + w, (row + 1) * rowH)
      ctx.stroke()
      // Top-edge highlight
      ctx.strokeStyle = palette.highlight
      ctx.lineWidth = 0.6
      ctx.beginPath()
      ctx.moveTo(x, row * rowH + 0.5)
      ctx.lineTo(x + w, row * rowH + 0.5)
      ctx.stroke()
      x += w
    }
    // Row-dividing line — also subtle
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.moveTo(0, (row + 1) * rowH)
    ctx.lineTo(SIZE_LARGE, (row + 1) * rowH)
    ctx.stroke()
  }
  return c
}

function drawVinylPlankHeight(): HTMLCanvasElement {
  // Very low-relief height map — vinyl is essentially flat. Just thin seams.
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  const rowH = 96
  const widths = [240, 320, 280, 360, 220, 300]
  let segIdx = 0
  for (let row = 0; row < SIZE_LARGE / rowH; row++) {
    let x = -((row * 73) % 220)
    while (x < SIZE_LARGE) {
      const w = widths[segIdx % widths.length]
      segIdx++
      ctx.strokeStyle = '#646464'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x + w, row * rowH); ctx.lineTo(x + w, (row + 1) * rowH); ctx.stroke()
      x += w
    }
    ctx.strokeStyle = '#646464'
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.moveTo(0, (row + 1) * rowH); ctx.lineTo(SIZE_LARGE, (row + 1) * rowH); ctx.stroke()
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Slate tile — dark hexagonal/rectangular slate for bathrooms
// ─────────────────────────────────────────────────────────────────────

function drawSlateTile(seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  // Dark slate base with subtle warm/cool variation
  ctx.fillStyle = '#3a3d44'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  // Cloud variation
  for (let i = 0; i < 90; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    const rad = 40 + r() * 100
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    const cool = r() < 0.5
    g.addColorStop(0, cool
      ? `rgba(70,80,95,${(0.10 + r() * 0.15).toFixed(3)})`
      : `rgba(95,80,70,${(0.10 + r() * 0.15).toFixed(3)})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
  }
  // Tile grid — large 128px tiles in a 4×4 grid with grout lines
  const tile = 128
  const grout = 3
  for (let row = 0; row < SIZE_LARGE / tile; row++) {
    for (let col = 0; col < SIZE_LARGE / tile; col++) {
      const x = col * tile, y = row * tile
      // Per-tile subtle color shift
      ctx.fillStyle = `rgba(0,0,0,${(r() * 0.10).toFixed(3)})`
      ctx.fillRect(x + grout, y + grout, tile - grout * 2, tile - grout * 2)
      // Some tiles get tiny mineral specks
      if (r() < 0.6) {
        for (let i = 0; i < 12; i++) {
          ctx.fillStyle = `rgba(255,255,255,${(0.10 + r() * 0.20).toFixed(3)})`
          ctx.fillRect(x + grout + r() * (tile - grout * 2), y + grout + r() * (tile - grout * 2), 1, 1)
        }
      }
    }
  }
  // Grout — dark recessed lines
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  for (let i = 0; i <= SIZE_LARGE / tile; i++) {
    ctx.fillRect(i * tile - grout / 2, 0, grout, SIZE_LARGE)
    ctx.fillRect(0, i * tile - grout / 2, SIZE_LARGE, grout)
  }
  // Slight per-tile veins
  ctx.lineWidth = 0.5
  for (let i = 0; i < 18; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${(0.04 + r() * 0.06).toFixed(3)})`
    ctx.beginPath()
    let x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    ctx.moveTo(x, y)
    for (let s = 0; s < 12; s++) {
      x += (r() - 0.5) * 24
      y += (r() - 0.5) * 24
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  return c
}

function drawSlateTileHeight(): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#a0a0a0'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  const tile = 128
  const grout = 3
  ctx.fillStyle = '#404040'
  for (let i = 0; i <= SIZE_LARGE / tile; i++) {
    ctx.fillRect(i * tile - grout / 2, 0, grout, SIZE_LARGE)
    ctx.fillRect(0, i * tile - grout / 2, SIZE_LARGE, grout)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Concrete wall — modern microcement / polished concrete
// ─────────────────────────────────────────────────────────────────────

function drawConcrete(seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#b8b4ad'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  // Layered cloud variation — broad
  for (let i = 0; i < 90; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    const rad = 80 + r() * 200
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, r() < 0.5
      ? `rgba(0,0,0,${(0.04 + r() * 0.07).toFixed(3)})`
      : `rgba(255,255,255,${(0.04 + r() * 0.07).toFixed(3)})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
  }
  // Aggregate specks (tiny stones in the mix)
  for (let i = 0; i < 5000; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    const dark = r() < 0.6
    ctx.fillStyle = dark
      ? `rgba(0,0,0,${(0.05 + r() * 0.20).toFixed(3)})`
      : `rgba(255,255,255,${(0.04 + r() * 0.10).toFixed(3)})`
    ctx.fillRect(x, y, 1, 1)
  }
  // Subtle hairline cracks
  ctx.lineWidth = 0.4
  for (let v = 0; v < 4; v++) {
    ctx.strokeStyle = `rgba(0,0,0,${(0.10 + r() * 0.10).toFixed(3)})`
    ctx.beginPath()
    let x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    ctx.moveTo(x, y)
    for (let s = 0; s < 30; s++) {
      x += (r() - 0.5) * 30
      y += (r() - 0.5) * 30
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Modern wallpaper — fine vertical stripe with soft texture
// ─────────────────────────────────────────────────────────────────────

function drawWallpaper(seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  // Warm off-white base
  ctx.fillStyle = '#f0eadc'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  // Vertical stripe pattern — alternating widths
  const stripeW = 12
  for (let x = 0; x < SIZE_LARGE; x += stripeW) {
    const isBand = (Math.floor(x / stripeW) % 2) === 0
    if (isBand) {
      ctx.fillStyle = 'rgba(190,165,110,0.08)'
      ctx.fillRect(x, 0, stripeW, SIZE_LARGE)
    }
  }
  // Linen-like cross weave on top
  ctx.lineWidth = 0.4
  for (let i = 0; i < SIZE_LARGE * 6; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    ctx.strokeStyle = r() < 0.5
      ? `rgba(0,0,0,${(0.04 + r() * 0.08).toFixed(3)})`
      : `rgba(255,255,255,${(0.04 + r() * 0.08).toFixed(3)})`
    ctx.beginPath()
    if (r() < 0.5) { ctx.moveTo(x, y); ctx.lineTo(x + 4, y) }
    else           { ctx.moveTo(x, y); ctx.lineTo(x, y + 4) }
    ctx.stroke()
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Better wall plaster (replaces flat one) — adds subtle bump
// ─────────────────────────────────────────────────────────────────────

function drawPlasterTextured(seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#f3ede0'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  for (let i = 0; i < 120; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    const rad = 40 + r() * 140
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, `rgba(140,115,80,${(r() * 0.04).toFixed(3)})`)
    g.addColorStop(1, 'rgba(140,115,80,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
  }
  for (let i = 0; i < 8000; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    ctx.fillStyle = r() < 0.5
      ? `rgba(0,0,0,${(r() * 0.04).toFixed(3)})`
      : `rgba(255,255,255,${(r() * 0.06).toFixed(3)})`
    ctx.fillRect(x, y, 1, 1)
  }
  return c
}

function drawPlasterHeight(seed: number): HTMLCanvasElement {
  const c = makeCanvas(SIZE_LARGE)
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, SIZE_LARGE, SIZE_LARGE)
  for (let i = 0; i < 8000; i++) {
    const x = r() * SIZE_LARGE, y = r() * SIZE_LARGE
    const v = Math.round(120 + (r() - 0.5) * 100)
    ctx.fillStyle = `rgb(${v},${v},${v})`
    ctx.fillRect(x, y, 1, 1)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Wall plaster — soft cloudy with speckles
// ─────────────────────────────────────────────────────────────────────

function drawWallPlaster(seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = '#f5efe1'
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < 60; i++) {
    const x = r() * SIZE, y = r() * SIZE
    const rad = 30 + r() * 80
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, `rgba(120,100,70,${(r() * 0.05).toFixed(3)})`)
    g.addColorStop(1, 'rgba(120,100,70,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
  }
  for (let i = 0; i < 1500; i++) {
    const x = r() * SIZE, y = r() * SIZE
    ctx.fillStyle = r() < 0.5
      ? `rgba(0,0,0,${(r() * 0.03).toFixed(3)})`
      : `rgba(255,255,255,${(r() * 0.06).toFixed(3)})`
    ctx.fillRect(x, y, 1, 1)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Matte plastic — for white appliances etc.
// ─────────────────────────────────────────────────────────────────────

function drawMattePlastic(color: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas()
  const ctx = c.getContext('2d')!
  const r = rng(seed)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < 1500; i++) {
    const x = r() * SIZE, y = r() * SIZE
    ctx.fillStyle = r() < 0.5
      ? `rgba(0,0,0,${(r() * 0.04).toFixed(3)})`
      : `rgba(255,255,255,${(r() * 0.06).toFixed(3)})`
    ctx.fillRect(x, y, 1, 1)
  }
  return c
}

// ─────────────────────────────────────────────────────────────────────
// Public — lazy-load all textures on first call
// ─────────────────────────────────────────────────────────────────────

export interface TextureBundle {
  // Wood
  woodOakC: HTMLCanvasElement
  woodOakN: HTMLCanvasElement
  woodWalnutC: HTMLCanvasElement
  woodWalnutN: HTMLCanvasElement
  // Fabric
  fabricBeigeC: HTMLCanvasElement
  fabricBeigeN: HTMLCanvasElement
  fabricGrayC: HTMLCanvasElement
  fabricGrayN: HTMLCanvasElement
  fabricBlueC: HTMLCanvasElement
  fabricBlueN: HTMLCanvasElement
  leatherBlackC: HTMLCanvasElement
  leatherBlackN: HTMLCanvasElement
  // Linen
  linenWhiteC: HTMLCanvasElement
  linenWhiteN: HTMLCanvasElement
  beddingC: HTMLCanvasElement
  beddingN: HTMLCanvasElement
  // Marble
  marbleC: HTMLCanvasElement
  marbleR: HTMLCanvasElement
  // Metal
  steelC: HTMLCanvasElement
  steelN: HTMLCanvasElement
  steelR: HTMLCanvasElement
  brassC: HTMLCanvasElement
  brassN: HTMLCanvasElement
  brassR: HTMLCanvasElement
  // Parquet
  parquetC: HTMLCanvasElement
  parquetN: HTMLCanvasElement
  // Walnut parquet — deeper archviz-grade floor (reuses parquet normal/roughness)
  parquetWalnutC: HTMLCanvasElement
  // Rug (legacy basic)
  rugC: HTMLCanvasElement
  // v16 — premium rug
  rugWoolC: HTMLCanvasElement
  rugWoolN: HTMLCanvasElement
  // Wall (legacy)
  wallC: HTMLCanvasElement
  // v16 — improved walls
  plasterC: HTMLCanvasElement
  plasterN: HTMLCanvasElement
  concreteC: HTMLCanvasElement
  concreteN: HTMLCanvasElement
  concreteR: HTMLCanvasElement
  wallpaperC: HTMLCanvasElement
  wallpaperN: HTMLCanvasElement
  wallpaperR: HTMLCanvasElement
  // v16 — modern floors
  vinylLightC: HTMLCanvasElement
  vinylLightN: HTMLCanvasElement
  vinylDarkC: HTMLCanvasElement
  vinylDarkN: HTMLCanvasElement
  slateC: HTMLCanvasElement
  slateN: HTMLCanvasElement
  // Plastic
  matteWhiteC: HTMLCanvasElement
  matteBlackC: HTMLCanvasElement
  // Roughness maps (derived from height) for the hero surfaces — micro-detail
  // breakup of specular/reflection. Linear data, sampled once per fragment.
  parquetR: HTMLCanvasElement
  woodOakR: HTMLCanvasElement
  // Weiche Oberflächen — der Schimmer eines Gewebes lebt vom Wechsel.
  fabricBeigeR: HTMLCanvasElement
  fabricGrayR: HTMLCanvasElement
  fabricBlueR: HTMLCanvasElement
  leatherBlackR: HTMLCanvasElement
  linenWhiteR: HTMLCanvasElement
  beddingR: HTMLCanvasElement
  rugWoolR: HTMLCanvasElement
  marbleN: HTMLCanvasElement
  woodWalnutR: HTMLCanvasElement
  plasterR: HTMLCanvasElement
  slateR: HTMLCanvasElement
  vinylLightR: HTMLCanvasElement
  vinylDarkR: HTMLCanvasElement
}

let _bundle: TextureBundle | null = null
let pendingTextures: Promise<TextureBundle> | undefined

// ─────────────────────────────────────────────────────────────────────
// IndexedDB cache — eliminates the 300-500 ms first-open cost on
// subsequent opens. We store each canvas as a PNG blob and rebuild on
// the next load.
//
// CACHE_VERSION is bumped whenever any generator changes; this triggers
// a full regeneration on the next load.
// ─────────────────────────────────────────────────────────────────────

const DB_NAME = 'omega-textures'
const DB_STORE = 'tex'
const CACHE_VERSION = 30  // 28: lange Dielen (Runde 7)

function openDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    let req: IDBOpenDBRequest
    try { req = indexedDB.open(DB_NAME, 1) } catch { return resolve(null) }
    req.onerror = req.onblocked = () => resolve(null)
    req.onsuccess = () => resolve(req.result)
    req.onupgradeneeded = () => {
      try { req.result.createObjectStore(DB_STORE) } catch { /* ignore */ }
    }
  })
}

async function dbGet(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly')
      const r = tx.objectStore(DB_STORE).get(key)
      r.onsuccess = () => resolve(r.result)
      r.onerror   = () => resolve(undefined)
    } catch { resolve(undefined) }
  })
}

async function dbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite')
      tx.objectStore(DB_STORE).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror    = () => resolve()
    } catch { resolve() }
  })
}

/** Convert canvas → PNG blob (async). */
function canvasToBlob(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      c.toBlob((b) => resolve(b), 'image/png')
    } catch { resolve(null) }
  })
}

/** Decode blob into a fresh canvas of identical dimensions. */
async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement | null> {
  try {
    const bmp = await createImageBitmap(blob)
    const c = document.createElement('canvas')
    c.width = bmp.width
    c.height = bmp.height
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bmp, 0, 0)
    bmp.close()
    return c
  } catch {
    return null
  }
}

/** Try to populate `_bundle` from IndexedDB. Returns true on success. */
async function tryLoadFromCache(): Promise<boolean> {
  const db = await openDB()
  if (!db) return false
  const meta = await dbGet(db, '__meta__') as { version?: number } | undefined
  if (!meta || meta.version !== CACHE_VERSION) {
    db.close()
    return false
  }
  const keys: (keyof TextureBundle)[] = [
    'woodOakC', 'woodOakN', 'woodWalnutC', 'woodWalnutN',
    'fabricBeigeC', 'fabricBeigeN', 'fabricGrayC', 'fabricGrayN', 'fabricBlueC', 'fabricBlueN',
    'leatherBlackC', 'leatherBlackN',
    'linenWhiteC', 'linenWhiteN', 'beddingC', 'beddingN',
    'marbleC', 'marbleR',
    'steelC', 'steelN', 'steelR', 'brassC', 'brassN', 'brassR',
    'parquetC', 'parquetN', 'parquetWalnutC',
    'rugC',
    'rugWoolC', 'rugWoolN',
    'wallC',
    'plasterC', 'plasterN',
    'concreteC', 'concreteN', 'concreteR', 'wallpaperC', 'wallpaperN', 'wallpaperR',
    'vinylLightC', 'vinylLightN',
    'vinylDarkC', 'vinylDarkN',
    'slateC', 'slateN',
    'matteWhiteC', 'matteBlackC',
    'parquetR', 'woodOakR', 'woodWalnutR', 'plasterR', 'slateR', 'vinylLightR', 'vinylDarkR',
    'fabricBeigeR', 'fabricGrayR', 'fabricBlueR', 'leatherBlackR', 'linenWhiteR', 'beddingR',
    'rugWoolR', 'marbleN',
  ]
  const partial: Partial<TextureBundle> = {}
  for (const k of keys) {
    const blob = await dbGet(db, k) as Blob | undefined
    if (!(blob instanceof Blob)) { db.close(); return false }
    const cv = await blobToCanvas(blob)
    if (!cv) { db.close(); return false }
    (partial as Record<string, HTMLCanvasElement>)[k] = cv
  }
  db.close()
  _bundle = partial as TextureBundle
  return true
}

/** Store the freshly generated bundle into IndexedDB (best-effort, non-blocking). */
async function saveToCache(bundle: TextureBundle): Promise<void> {
  const db = await openDB()
  if (!db) return
  const keys = Object.keys(bundle) as (keyof TextureBundle)[]
  for (const k of keys) {
    const blob = await canvasToBlob(bundle[k])
    if (blob) await dbPut(db, k, blob)
  }
  await dbPut(db, '__meta__', { version: CACHE_VERSION })
  db.close()
}

/**
 * Async variant of `getTextures()`. Tries to fetch from IndexedDB cache
 * first; falls back to procedural generation. Subsequent calls are
 * synchronous via the in-memory `_bundle`.
 */
export async function getTexturesAsync(): Promise<TextureBundle> {
  if (_bundle) return _bundle
  // StrictMode and a rapid switch between photo and 3D can otherwise
  // decode every bitmap twice before the first cache read has completed.
  return pendingTextures ??= loadTextures().finally(() => { pendingTextures = undefined })
}

async function loadTextures(): Promise<TextureBundle> {
  const ok = await tryLoadFromCache()
  if (ok && _bundle) return _bundle
  const fresh = getTextures()  // synchronous generation
  // Fire-and-forget cache write; failures are silently tolerated.
  saveToCache(fresh).catch(() => {})
  return fresh
}

export function getTextures(): TextureBundle {
  if (_bundle) return _bundle
  if (typeof document === 'undefined') {
    throw new Error('getTextures() called in non-browser environment')
  }

  const woodOakC     = drawWoodColor({ base: '#b6a181', dark: '#6e5c46', highlight: '#dccbb0' }, 1)
  const woodOakH     = drawWoodHeight(1)
  const woodOakN     = heightToNormal(woodOakH, 0.6)

  const woodWalnutC  = drawWoodColor({ base: '#564439', dark: '#2a211b', highlight: '#7a6450' }, 3)
  const woodWalnutH  = drawWoodHeight(3)
  const woodWalnutN  = heightToNormal(woodWalnutH, 0.6)

  const fabricBeigeC = drawFabric('#cdb992', 7)
  const fabricBeigeH = drawFabricHeight(7)
  const fabricBeigeN = heightToNormal(fabricBeigeH, 0.5)

  const fabricGrayC  = drawFabric('#9b9b96', 9)
  const fabricGrayN  = heightToNormal(fabricGrayC, 0.4)
  const fabricBlueC  = drawFabric('#5a7da0', 71)
  const fabricBlueN  = heightToNormal(fabricBlueC, 0.4)
  // Leather: same fabric generator with a darker palette + tighter weave look
  const leatherBlackC = drawFabric('#2a2724', 73)
  const leatherBlackN = heightToNormal(leatherBlackC, 0.5)

  const linenWhiteC  = drawLinen('#ffffff', 11)
  const linenWhiteN  = heightToNormal(linenWhiteC, 0.4)
  const beddingC     = drawLinen('#e8dfca', 12)
  const beddingN     = heightToNormal(beddingC, 0.4)

  /*
   * Rauheit für die weichen Oberflächen.
   *
   * Bis hierher hatten Böden, Wände und Metalle eine Rauheitskarte — Polster,
   * Leder, Leinen und Teppich dagegen **keine einzige**. Sie standen auf einer
   * festen Zahl (Stoff 0.95, Leder 0.55) über die ganze Fläche.
   *
   * Ausgerechnet bei Textilien ist das der auffälligste Fehler, den ein
   * Material haben kann: ein Gewebe besteht aus Kett- und Schussfäden, die das
   * Licht unterschiedlich brechen, und dieser wechselnde Schimmer ist das,
   * woran das Auge Stoff von lackiertem Kunststoff unterscheidet. `sheen` allein
   * — das gab es schon — setzt nur den Saum bei streifendem Licht; die Fläche
   * dazwischen blieb gleichmässig.
   *
   * Die Werte sind nach Materialverhalten gestaffelt: Wollteppich schwankt am
   * stärksten (langer Flor, tiefe Schatten), Leinen am wenigsten (glatt
   * gewebt), Leder liegt dazwischen, aber mit dem grössten Sprung zwischen
   * Narbe und Tiefe.
   */
  const fabricBeigeR  = heightToRoughness(fabricBeigeH, 0.24)
  const fabricGrayR   = heightToRoughness(fabricGrayC, 0.22, true)
  const fabricBlueR   = heightToRoughness(fabricBlueC, 0.22, true)
  const leatherBlackR = heightToRoughness(leatherBlackC, 0.34, true)
  const linenWhiteR   = heightToRoughness(linenWhiteC, 0.16, true)
  const beddingR      = heightToRoughness(beddingC, 0.18, true)

  const marbleC      = drawMarble(13)
  const marbleR      = heightToRoughness(marbleC, 0.18)
  // Marmor hatte eine Rauheits-, aber keine Normalkarte. Auch polierter Stein
  // ist nicht spiegelglatt: die Adern liegen minimal tiefer als der Grundstein,
  // weil sie weicher sind und beim Schleifen stärker abtragen.
  const marbleN      = heightToNormal(marbleC, 0.25)

  const steelC       = drawBrushedMetal('#bdbcb6', 17)
  const steelH       = drawBrushedMetalHeight(17)
  const steelN       = heightToNormal(steelH, 0.4)
  // Brushed metal lives on varying roughness along the grain — derive it from
  // the brushing height so the streaks read as real anisotropic metal.
  const steelR       = heightToRoughness(steelH, 0.3)

  const brassC       = drawBrushedMetal('#d4b063', 19)
  const brassH       = drawBrushedMetalHeight(19)
  const brassN       = heightToNormal(brassH, 0.4)
  const brassR       = heightToRoughness(brassH, 0.3)

  const parquetC       = drawParquet(23)
  const parquetWalnutC = drawParquet(23, PLANK_WALNUT)
  const parquetH       = drawParquetHeight()
  const parquetN       = heightToNormal(parquetH, 1.5)

  // Legacy rug
  const rugC         = drawRug('#9a8052', 29)

  // Premium wool rug — used by default in v16
  const rugWoolC     = drawRugWoolColor(
    { base: '#9a9082', dark: '#4a4439', highlight: '#c3bcad', accent: '#6f685c' },
    41,
  )
  const rugWoolH     = drawRugWoolHeight(41)
  const rugWoolN     = heightToNormal(rugWoolH, 1.2)
  const rugWoolR     = heightToRoughness(rugWoolH, 0.38)

  // Wall — keep legacy, add textured plaster + concrete + wallpaper
  const wallC        = drawWallPlaster(31)
  const plasterC     = drawPlasterTextured(43)
  const plasterH     = drawPlasterHeight(43)
  const plasterN     = heightToNormal(plasterH, 0.7)
  const concreteC    = drawConcrete(47)
  // Concrete/wallpaper had no relief — derive a normal + roughness from the
  // colour canvas (its luminance tracks the surface structure), de-flattening
  // these large wall surfaces for free (no new noise).
  const concreteN    = heightToNormal(concreteC, 0.6)
  const concreteR    = heightToRoughness(concreteC, 0.2)
  const wallpaperC   = drawWallpaper(53)
  const wallpaperN   = heightToNormal(wallpaperC, 0.4)
  const wallpaperR   = heightToRoughness(wallpaperC, 0.14)

  // Modern floors
  const vinylLightC  = drawVinylPlank(
    { baseR: 218, baseG: 200, baseB: 170, variation: 14, grainDarkAlpha: 0.15,
      highlight: 'rgba(255,250,240,0.20)', border: 'rgba(120,95,60,0.35)' },
    61,
  )
  const vinylLightH  = drawVinylPlankHeight()
  const vinylLightN  = heightToNormal(vinylLightH, 0.4)
  const vinylDarkC   = drawVinylPlank(
    { baseR: 78, baseG: 58, baseB: 44, variation: 10, grainDarkAlpha: 0.40,
      highlight: 'rgba(170,140,100,0.10)', border: 'rgba(20,12,8,0.6)' },
    63,
  )
  const vinylDarkH   = drawVinylPlankHeight()
  const vinylDarkN   = heightToNormal(vinylDarkH, 0.4)

  const slateC       = drawSlateTile(67)
  const slateH       = drawSlateTileHeight()
  const slateN       = heightToNormal(slateH, 1.1)

  const matteWhiteC  = drawMattePlastic('#f5f0e6', 37)
  const matteBlackC  = drawMattePlastic('#1a1a1d', 39)

  // Roughness maps from the existing height fields (free micro-detail).
  const parquetR     = heightToRoughness(parquetH, 0.22)
  const woodOakR     = heightToRoughness(woodOakH, 0.18)
  const woodWalnutR  = heightToRoughness(woodWalnutH, 0.18)
  const plasterR     = heightToRoughness(plasterH, 0.16)
  const slateR       = heightToRoughness(slateH, 0.28)
  const vinylLightR  = heightToRoughness(vinylLightH, 0.16)
  const vinylDarkR   = heightToRoughness(vinylDarkH, 0.16)

  _bundle = {
    woodOakC, woodOakN,
    woodWalnutC, woodWalnutN,
    fabricBeigeC, fabricBeigeN,
    fabricBeigeR, fabricGrayR, fabricBlueR, leatherBlackR, linenWhiteR, beddingR, rugWoolR, marbleN,
    fabricGrayC, fabricGrayN,
    fabricBlueC, fabricBlueN,
    leatherBlackC, leatherBlackN,
    linenWhiteC, linenWhiteN, beddingC, beddingN,
    marbleC, marbleR,
    steelC, steelN, steelR,
    brassC, brassN, brassR,
    parquetC, parquetN, parquetWalnutC,
    rugC,
    rugWoolC, rugWoolN,
    wallC,
    plasterC, plasterN,
    concreteC, concreteN, concreteR, wallpaperC, wallpaperN, wallpaperR,
    vinylLightC, vinylLightN,
    vinylDarkC, vinylDarkN,
    slateC, slateN,
    matteWhiteC, matteBlackC,
    parquetR, woodOakR, woodWalnutR, plasterR, slateR, vinylLightR, vinylDarkR,
  }
  return _bundle
}
