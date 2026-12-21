/**
 * canvasGlyphs.ts — v14 visual upgrade.
 *
 * Drawing primitives for the 2D top-down plan canvas. The goal is to give
 * every placed object (device / furniture / wall / room label) a clean,
 * recognizable, depth-aware look without resorting to SVG sprites.
 *
 * All functions take a 2D context that is already transformed to the
 * object's local space (origin = object center, no rotation applied yet).
 * Caller is responsible for `ctx.save()/translate/rotate/restore`.
 *
 * Coordinates passed are in SCREEN pixels (already zoom-scaled by caller).
 *
 * Style tokens are read once from CSS variables; callers may pass
 * overrides for selection highlight, hover, etc.
 */

import type { Material } from '@/data/materials'
import type { RoomLighting } from '@/lib/lighting'

export interface Theme {
  paper: string
  paperEdge: string
  paperShadow: string
  gridMinor: string
  gridMajor: string
  roomFill: string
  roomStroke: string
  wallFill: string
  wallEdge: string
  wallShadow: string
  furnFill: string
  furnStroke: string
  furnDetail: string
  shadow: string
  fg: string
  muted: string
  accent: string
  surface: string
  /** Selection / handle language */
  select: string
  selectSoft: string
  selectFaint: string
  handleFill: string
  handleOn: string
  measure: string
  zoneFill: string
  zoneStroke: string
  zoneLabel: string
}

/** Read CSS variables once; pass into draw functions for consistency. */
export function readTheme(element: Element = document.documentElement): Theme {
  const cs = getComputedStyle(element)
  const v = (n: string, fallback: string) => cs.getPropertyValue(n).trim() || fallback
  return {
    paper:        v('--canvas-paper',        '#ffffff'),
    paperEdge:    v('--canvas-paper-edge',   'rgba(200, 182, 142,0.40)'),
    paperShadow:  v('--canvas-paper-shadow', 'rgba(20,16,8,0.10)'),
    gridMinor:    v('--canvas-grid-minor',   'rgba(200, 182, 142,0.05)'),
    gridMajor:    v('--canvas-grid-major',   'rgba(200, 182, 142,0.11)'),
    roomFill:     v('--canvas-room-fill',    'rgba(232,228,218,0.55)'),
    roomStroke:   v('--canvas-room-stroke',  'rgba(199, 162, 78,0.16)'),
    wallFill:     v('--canvas-wall-fill',    '#2a2a30'),
    wallEdge:     v('--canvas-wall-edge',    '#C7A24E'),
    wallShadow:   v('--canvas-wall-shadow',  'rgba(20,16,8,0.18)'),
    furnFill:     v('--canvas-furn-fill',    '#f5efe0'),
    furnStroke:   v('--canvas-furn-stroke',  'rgba(200, 182, 142,0.40)'),
    furnDetail:   v('--canvas-furn-detail',  'rgba(200, 182, 142,0.25)'),
    shadow:       v('--canvas-shadow',       'rgba(0,0,0,0.55)'),
    fg:           v('--fg',                  '#F1ECE1'),
    muted:        v('--muted',               '#8B8478'),
    accent:       v('--accent',              '#C7A24E'),
    surface:      v('--surface',             '#17161A'),
    select:       v('--canvas-select',       '#C7A24E'),
    selectSoft:   v('--canvas-select-soft',  'rgba(199, 162, 78,0.55)'),
    selectFaint:  v('--canvas-select-faint', 'rgba(199, 162, 78,0.16)'),
    handleFill:   v('--canvas-handle-fill',  '#121113'),
    handleOn:     v('--canvas-handle-on',    '#FFFFFF'),
    measure:      v('--canvas-measure',      '#E8C879'),
    zoneFill:     v('--canvas-zone-fill',    'rgba(46,229,157,0.12)'),
    zoneStroke:   v('--canvas-zone-stroke',  'rgba(46,229,157,0.80)'),
    zoneLabel:    v('--canvas-zone-label',   '#2EE59D'),
  }
}

// ─────────────────────────────────────────────────────────────────────
// Generic helpers
// ─────────────────────────────────────────────────────────────────────

/** Rounded-rectangle path, stroke or fill yourself afterward. */
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.lineTo(x + w - rr, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr)
  ctx.lineTo(x + w, y + h - rr)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
  ctx.lineTo(x + rr, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr)
  ctx.lineTo(x, y + rr)
  ctx.quadraticCurveTo(x, y, x + rr, y)
  ctx.closePath()
}

/** Apply a soft drop-shadow to the next draw op. Cheap. */
export function withShadow(
  ctx: CanvasRenderingContext2D,
  color: string, blur: number, offsetY: number, fn: () => void,
) {
  ctx.save()
  ctx.shadowColor = color
  ctx.shadowBlur = blur
  ctx.shadowOffsetY = offsetY
  fn()
  ctx.restore()
}

// ─────────────────────────────────────────────────────────────────────
// Walls — solid base with light top-edge highlight + soft shadow
// ─────────────────────────────────────────────────────────────────────

/**
 * Draw a wall as a stroked thick line with a subtle outer shadow and
 * a thin gold accent on top so it reads as "edge of room", not a
 * generic line. Caller passes screen-space endpoints.
 */
export function drawWall(
  ctx: CanvasRenderingContext2D,
  ax: number, ay: number, bx: number, by: number,
  thicknessPx: number,
  selected: boolean,
  theme: Theme,
  subtype: 'wall' | 'door' | 'window' = 'wall',
  /** Opening width as fraction of wall length (0..1) — defaults derived from subtype */
  openingFrac = 0,
) {
  const t = Math.max(2, thicknessPx)
  const dx = bx - ax, dy = by - ay
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len, uy = dy / len

  // For openings, draw the wall in two segments and the opening glyph in the middle
  if (subtype === 'door' || subtype === 'window') {
    const op = Math.max(0.10, Math.min(0.7, openingFrac || (subtype === 'door' ? 0.30 : 0.35)))
    const segLen = (1 - op) / 2 * len
    const x1a = ax,                  y1a = ay
    const x1b = ax + ux * segLen,    y1b = ay + uy * segLen
    const x2a = bx - ux * segLen,    y2a = by - uy * segLen
    const x2b = bx,                  y2b = by
    // Two side segments (regular wall draw)
    for (const [sa, sb] of [[[x1a, y1a], [x1b, y1b]], [[x2a, y2a], [x2b, y2b]]] as const) {
      ctx.save()
      ctx.shadowColor = theme.wallShadow
      ctx.shadowBlur = Math.min(8, t)
      ctx.shadowOffsetY = 1.5
      ctx.lineCap = 'round'
      ctx.strokeStyle = selected ? theme.accent : theme.wallFill
      ctx.lineWidth = t
      ctx.beginPath()
      ctx.moveTo(sa[0], sa[1])
      ctx.lineTo(sb[0], sb[1])
      ctx.stroke()
      ctx.restore()
    }
    // Door arc: short threshold + 90° swing arc
    if (subtype === 'door') {
      ctx.save()
      ctx.strokeStyle = selected ? theme.accent : 'rgba(200, 182, 142,0.5)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(x1b, y1b)
      ctx.lineTo(x2a, y2a)
      ctx.stroke()
      // Arc — quarter circle from x1b sweeping to perpendicular
      const radius = op * len
      const ang = Math.atan2(uy, ux)
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.arc(x1b, y1b, radius, ang, ang - Math.PI / 2, true)
      ctx.stroke()
      ctx.setLineDash([])
      // Door panel line (90° open)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x1b, y1b)
      ctx.lineTo(x1b + Math.cos(ang - Math.PI / 2) * radius, y1b + Math.sin(ang - Math.PI / 2) * radius)
      ctx.stroke()
      ctx.restore()
    } else {
      // Window: parallel double line with glass tint
      ctx.save()
      const nx = -uy, ny = ux
      const off = t * 0.35
      // Background fill (glass tint)
      ctx.fillStyle = 'rgba(140, 180, 220, 0.30)'
      ctx.beginPath()
      ctx.moveTo(x1b + nx * off, y1b + ny * off)
      ctx.lineTo(x2a + nx * off, y2a + ny * off)
      ctx.lineTo(x2a - nx * off, y2a - ny * off)
      ctx.lineTo(x1b - nx * off, y1b - ny * off)
      ctx.closePath()
      ctx.fill()
      // Two parallel rails
      ctx.strokeStyle = selected ? theme.accent : theme.wallFill
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(x1b + nx * off, y1b + ny * off)
      ctx.lineTo(x2a + nx * off, y2a + ny * off)
      ctx.moveTo(x1b - nx * off, y1b - ny * off)
      ctx.lineTo(x2a - nx * off, y2a - ny * off)
      ctx.stroke()
      // Center mullion
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x1b, y1b)
      ctx.lineTo(x2a, y2a)
      ctx.stroke()
      ctx.restore()
    }
    if (selected) {
      ctx.strokeStyle = 'rgba(200, 182, 142,0.22)'
      ctx.lineWidth = t + 8
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by)
      ctx.stroke()
    }
    return
  }

  // Solid wall — original code path
  ctx.save()
  ctx.shadowColor = theme.wallShadow
  ctx.shadowBlur = Math.min(8, t)
  ctx.shadowOffsetY = 1.5
  ctx.lineCap = 'round'
  ctx.strokeStyle = selected ? theme.accent : theme.wallFill
  ctx.lineWidth = t
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.lineTo(bx, by)
  ctx.stroke()
  ctx.restore()

  if (t >= 6) {
    ctx.lineCap = 'round'
    ctx.strokeStyle = selected ? theme.accent : 'rgba(200, 182, 142,0.35)'
    ctx.lineWidth = Math.max(1, t * 0.18)
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.stroke()
  }
  if (selected) {
    ctx.strokeStyle = 'rgba(200, 182, 142,0.22)'
    ctx.lineWidth = t + 8
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.stroke()
  }
}

// ─────────────────────────────────────────────────────────────────────
// Rooms — fill polygons under walls + label plates
// ─────────────────────────────────────────────────────────────────────

/** Fill a room polygon (in screen-space points) with a tinted background. */
export function drawRoomFill(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  theme: Theme,
  zoneType: 'indoor' | 'outdoor' = 'indoor',
) {
  if (pts.length < 3) return
  ctx.save()

  if (zoneType === 'outdoor') {
    // Terrace: warm wood-deck tint + decking plank lines + dashed green border
    const minX = Math.min(...pts.map((p) => p.x))
    const maxX = Math.max(...pts.map((p) => p.x))
    const minY = Math.min(...pts.map((p) => p.y))
    const maxY = Math.max(...pts.map((p) => p.y))

    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
    ctx.closePath()
    // Greenish-warm outdoor tint
    ctx.fillStyle = 'rgba(150, 175, 130, 0.16)'
    ctx.fill()

    // Clip to polygon and draw decking planks
    ctx.save()
    ctx.clip()
    ctx.strokeStyle = 'rgba(120, 145, 100, 0.30)'
    ctx.lineWidth = 1
    const plankGap = 18
    for (let y = minY; y <= maxY; y += plankGap) {
      ctx.beginPath()
      ctx.moveTo(minX, y)
      ctx.lineTo(maxX, y)
      ctx.stroke()
    }
    ctx.restore()

    // Dashed green border to signal "outdoor / free zone"
    ctx.strokeStyle = 'rgba(110, 160, 95, 0.65)'
    ctx.lineWidth = 1.5
    ctx.setLineDash([7, 4])
    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
    ctx.closePath()
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()
    return
  }

  ctx.fillStyle = theme.roomFill
  ctx.strokeStyle = theme.roomStroke
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/* ───────── material floor rendering ───────── */

/** #rrggbb + alpha → rgba() */
function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

/** Darken a hex colour toward black (amount 0..1). */
function shadeHex(hex: string, amount: number): string {
  const h = hex.replace('#', '')
  const r = Math.round(parseInt(h.slice(0, 2), 16) * (1 - amount))
  const g = Math.round(parseInt(h.slice(2, 4), 16) * (1 - amount))
  const b = Math.round(parseInt(h.slice(4, 6), 16) * (1 - amount))
  return `rgb(${r},${g},${b})`
}

/** Mix a hex colour toward white (amount 0..1). */
function mixToWhite(hex: string, amount: number): string {
  const h = hex.replace('#', '')
  const mix = (c: number) => Math.round(c + (255 - c) * amount).toString(16).padStart(2, '0')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `#${mix(r)}${mix(g)}${mix(b)}`
}

/**
 * Pull a material colour toward the cool plan paper (amount 0..1) so warm
 * woods and terracottas read muted-technical on the blueprint instead of
 * fighting the cool UI — material identity stays, saturation calms down.
 */
function coolHex(hex: string, amount: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  // Cool anchor — slate blue between paper and surface tokens.
  const cr = 56, cg = 62, cb = 86
  const mix = (a: number, c: number) => Math.round(a + (c - a) * amount)
  const rr = mix(r, cr).toString(16).padStart(2, '0')
  const gg = mix(g, cg).toString(16).padStart(2, '0')
  const bb = mix(b, cb).toString(16).padStart(2, '0')
  return `#${rr}${gg}${bb}`
}

/**
 * Render an indoor room's floor from its resolved catalog material, plus an
 * optional ambient-light glow derived from the room's luminaires. Kept subtle
 * so the blueprint stays legible while the space gains material identity — the
 * "this feels like my home" layer. (Outdoor zones keep `drawRoomFill`.)
 */
export function drawRoomFloor(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  material: Material,
  lighting?: RoomLighting,
  planZoom?: number,
) {
  if (pts.length < 3) return
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const w = maxX - minX
  const h = maxY - minY

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()

  // Subtle base tint in the material colour, cooled toward the plan paper
  // so the blueprint keeps its technical, premium-dark read.
  const planColor = coolHex(material.color, 0.58)
  if(planZoom){
    ctx.fillStyle='#fffcf6'
    ctx.fill()
  }
  ctx.fillStyle = planZoom ? hexA(material.color,.45) : hexA(planColor, 0.12)
  ctx.fill()

  ctx.save()
  ctx.clip()
  ctx.lineWidth = 1
  ctx.strokeStyle = hexA(shadeHex(planColor, 0.35), 0.22)

  if (material.pattern === 'planks') {
    const plank = planZoom ? Math.max(7,22*planZoom) : 24
    for (let y = minY; y <= maxY; y += plank) {
      ctx.beginPath(); ctx.moveTo(minX, y); ctx.lineTo(maxX, y); ctx.stroke()
    }
    let row = 0
    for (let y = minY; y < maxY; y += plank) {
      const length=planZoom ? plank*6 : 160
      const off = (row % 2) * length/2
      for (let x = minX + off; x <= maxX; x += length) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + plank); ctx.stroke()
      }
      row++
    }
  } else if (material.pattern === 'tiles') {
    const tile = planZoom ? Math.max(10,55*planZoom) : 30
    for (let x = minX; x <= maxX; x += tile) { ctx.beginPath(); ctx.moveTo(x, minY); ctx.lineTo(x, maxY); ctx.stroke() }
    for (let y = minY; y <= maxY; y += tile) { ctx.beginPath(); ctx.moveTo(minX, y); ctx.lineTo(maxX, y); ctx.stroke() }
  } else if (material.pattern === 'weave') {
    ctx.strokeStyle = hexA(shadeHex(planColor, 0.25), 0.10)
    const gap = 6
    for (let x = minX; x <= maxX; x += gap) { ctx.beginPath(); ctx.moveTo(x, minY); ctx.lineTo(x, maxY); ctx.stroke() }
  } else if (material.pattern === 'speckle') {
    ctx.fillStyle = hexA(shadeHex(planColor, 0.30), 0.16)
    for (let x = minX; x <= maxX; x += 14) {
      for (let y = minY; y <= maxY; y += 14) {
        const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0
        if (hsh % 5 === 0) {
          ctx.beginPath()
          ctx.arc(x + (hsh % 7), y + (hsh % 5), 1.1, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
  }
  // 'smooth' → no structure lines

  // Ambient glow from the room's lights (warm/cool per colour temperature).
  // Softened toward white so lit rooms read as a gentle warm-white halo on
  // the technical plan instead of a saturated orange wash.
  if (lighting?.on && lighting.intensity > 0) {
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    const rad = Math.max(w, h) * 0.75 || 1
    const a = 0.04 + Math.min(0.13, lighting.intensity * 0.11)
    const glow = mixToWhite(lighting.color, 0.45)
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
    grad.addColorStop(0, hexA(glow, a))
    grad.addColorStop(1, hexA(glow, 0))
    ctx.fillStyle = grad
    ctx.fillRect(minX, minY, w, h)
  }

  ctx.restore() // unclip
  ctx.restore()
}

/** Polygon centroid (for label auto-placement). */
export function centroid(pts: { x: number; y: number }[]): { x: number; y: number } {
  let cx = 0, cy = 0
  for (const p of pts) { cx += p.x; cy += p.y }
  return { x: cx / pts.length, y: cy / pts.length }
}

/** Room label — clean sans pill plate (reference language, no ornament). */
export function drawRoomLabel(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, text: string, size: number,
  theme: Theme,
) {
  ctx.save()
  ctx.font = `600 ${size}px "Inter", -apple-system, system-ui, sans-serif`
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0.01em'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const metrics = ctx.measureText(text)
  const padX = Math.max(10, size * 0.65)
  const padY = Math.max(4, size * 0.3)
  const w = metrics.width + padX * 2
  const h = size + padY * 2

  // Plate
  ctx.shadowColor = theme.shadow
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 2
  ctx.fillStyle = theme.surface
  roundRect(ctx, x - w / 2, y - h / 2, w, h, h / 2)
  ctx.fill()
  ctx.shadowBlur = 0

  // Edge
  ctx.strokeStyle = 'rgba(200, 182, 142,0.28)'
  ctx.lineWidth = 1
  roundRect(ctx, x - w / 2, y - h / 2, w, h, h / 2)
  ctx.stroke()

  // Text
  ctx.fillStyle = theme.fg
  ctx.fillText(text, x, y)
  ctx.restore()
}

// ─────────────────────────────────────────────────────────────────────
// Furniture — top-down recognizable shapes per furnitureId
// ─────────────────────────────────────────────────────────────────────

export interface FurnitureDrawArgs {
  ctx: CanvasRenderingContext2D
  /** Local-frame width (px, screen-space). Centered at origin. */
  w: number
  h: number
  selected: boolean
  hovered: boolean
  theme: Theme
  zoom: number
}

/** Default body fill — used by every furniture shape. */
function furnitureBase(args: FurnitureDrawArgs, radius = 4) {
  const { ctx, w, h, selected, hovered, theme } = args
  // Drop shadow
  ctx.save()
  ctx.shadowColor = theme.shadow
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 2
  ctx.fillStyle = theme.furnFill
  roundRect(ctx, -w / 2, -h / 2, w, h, radius)
  ctx.fill()
  ctx.restore()

  // Stroke
  ctx.strokeStyle = selected ? theme.accent
    : hovered ? 'rgba(199, 162, 78,0.6)'
    : theme.furnStroke
  ctx.lineWidth = selected ? 2 : 1
  roundRect(ctx, -w / 2, -h / 2, w, h, radius)
  ctx.stroke()
}

/** Sofa: base + 2-3 cushion bumps along the long side + back rail. */
function drawSofa(args: FurnitureDrawArgs) {
  furnitureBase(args, 8)
  const { ctx, w, h, theme } = args
  // back rail (at top of sofa, the long edge)
  const longSide = w >= h
  ctx.fillStyle = theme.furnDetail
  if (longSide) {
    // Backrest occupies top ~25%
    ctx.fillRect(-w / 2 + 2, -h / 2 + 2, w - 4, Math.max(3, h * 0.22))
    // Cushions: 3 across
    const innerW = (w - 8) / 3
    const yy = -h / 2 + h * 0.32
    for (let i = 0; i < 3; i++) {
      const xx = -w / 2 + 4 + i * innerW
      ctx.strokeStyle = theme.furnDetail
      ctx.lineWidth = 1
      roundRect(ctx, xx + 1, yy, innerW - 2, h * 0.55, 4)
      ctx.stroke()
    }
  } else {
    ctx.fillRect(-w / 2 + 2, -h / 2 + 2, Math.max(3, w * 0.22), h - 4)
    const innerH = (h - 8) / 3
    const xx = -w / 2 + w * 0.32
    for (let i = 0; i < 3; i++) {
      const yy = -h / 2 + 4 + i * innerH
      ctx.strokeStyle = theme.furnDetail
      roundRect(ctx, xx, yy + 1, w * 0.55, innerH - 2, 4)
      ctx.stroke()
    }
  }
}

/** Bed: pillow strip on top edge + duvet line. */
function drawBed(args: FurnitureDrawArgs) {
  furnitureBase(args, 4)
  const { ctx, w, h, theme } = args
  // Pillow (top short edge)
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  const pillowH = Math.max(6, h * 0.18)
  roundRect(ctx, -w / 2 + 6, -h / 2 + 4, w - 12, pillowH, 3)
  ctx.fill(); ctx.stroke()
  // Two pillow halves divider
  if (w > 80) {
    ctx.beginPath()
    ctx.moveTo(0, -h / 2 + 4)
    ctx.lineTo(0, -h / 2 + 4 + pillowH)
    ctx.stroke()
  }
  // Duvet edge
  ctx.strokeStyle = theme.furnDetail
  ctx.beginPath()
  ctx.moveTo(-w / 2 + 6, -h / 2 + 4 + pillowH + 4)
  ctx.lineTo(w / 2 - 6, -h / 2 + 4 + pillowH + 4)
  ctx.stroke()
}

/** Table: surface + 4 corner circles for legs hint. */
function drawTable(args: FurnitureDrawArgs) {
  furnitureBase(args, 4)
  const { ctx, w, h, theme } = args
  const r = Math.min(3, Math.min(w, h) * 0.06)
  ctx.fillStyle = theme.furnDetail
  for (const [sx, sy] of [[-1,-1],[1,-1],[-1,1],[1,1]] as const) {
    ctx.beginPath()
    ctx.arc(sx * (w / 2 - r * 2), sy * (h / 2 - r * 2), r, 0, Math.PI * 2)
    ctx.fill()
  }
}

/** Coffee table: rounded with subtle top-surface line. */
function drawCoffeeTable(args: FurnitureDrawArgs) {
  furnitureBase(args, 12)
  const { ctx, w, h, theme } = args
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  roundRect(ctx, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 8)
  ctx.stroke()
}

/** Wardrobe: full body + door divisions. */
function drawWardrobe(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h, theme } = args
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  // Estimate doors based on wider dimension
  const longSide = w >= h
  const doors = Math.max(2, Math.floor((longSide ? w : h) / 50))
  if (longSide) {
    const dw = w / doors
    for (let i = 1; i < doors; i++) {
      ctx.beginPath()
      ctx.moveTo(-w / 2 + i * dw, -h / 2 + 2)
      ctx.lineTo(-w / 2 + i * dw,  h / 2 - 2)
      ctx.stroke()
    }
    // Door handles — small dots
    ctx.fillStyle = theme.accent
    for (let i = 0; i < doors; i++) {
      ctx.beginPath()
      ctx.arc(-w / 2 + (i + 0.5) * dw + (i % 2 ? 4 : -4), 0, 1.2, 0, Math.PI * 2)
      ctx.fill()
    }
  } else {
    const dh = h / doors
    for (let i = 1; i < doors; i++) {
      ctx.beginPath()
      ctx.moveTo(-w / 2 + 2, -h / 2 + i * dh)
      ctx.lineTo(w / 2 - 2,  -h / 2 + i * dh)
      ctx.stroke()
    }
  }
}

/** Kitchen row: cabinet divisions + sink/cooktop hint. */
function drawKitchenRow(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h, theme } = args
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  const longSide = w >= h
  const slots = Math.max(3, Math.floor((longSide ? w : h) / 50))
  if (longSide) {
    const sw = w / slots
    for (let i = 1; i < slots; i++) {
      ctx.beginPath()
      ctx.moveTo(-w / 2 + i * sw, -h / 2 + 2)
      ctx.lineTo(-w / 2 + i * sw,  h / 2 - 2)
      ctx.stroke()
    }
    // Cooktop ring (one slot from left at 1/3) + sink (square at 2/3)
    const ringR = Math.min(h * 0.25, sw * 0.28)
    ctx.strokeStyle = theme.furnDetail
    ctx.beginPath()
    ctx.arc(-w / 2 + sw * Math.floor(slots / 3) + sw / 2, 0, ringR, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(-w / 2 + sw * Math.floor(slots / 3) + sw / 2, 0, ringR * 0.55, 0, Math.PI * 2)
    ctx.stroke()
    const sinkX = -w / 2 + sw * Math.floor((2 * slots) / 3) + sw / 2 - sw * 0.32
    ctx.strokeRect(sinkX, -h * 0.3, sw * 0.65, h * 0.6)
  }
}

/** TV-Sideboard: 2-3 cabinet doors. */
function drawSideboard(args: FurnitureDrawArgs) {
  furnitureBase(args, 4)
  const { ctx, w, h, theme } = args
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  const sections = 3
  const sw = w / sections
  for (let i = 1; i < sections; i++) {
    ctx.beginPath()
    ctx.moveTo(-w / 2 + i * sw, -h / 2 + 2)
    ctx.lineTo(-w / 2 + i * sw,  h / 2 - 2)
    ctx.stroke()
  }
}

/** Rug: simple rounded outline, more transparent than other furniture. */
function drawRug(args: FurnitureDrawArgs) {
  const { ctx, w, h, selected, theme } = args
  ctx.save()
  ctx.fillStyle = 'rgba(199, 162, 78,0.08)'
  ctx.strokeStyle = selected ? theme.accent : 'rgba(200, 182, 142,0.40)'
  ctx.setLineDash([6, 4])
  ctx.lineWidth = 1.5
  roundRect(ctx, -w / 2, -h / 2, w, h, 12)
  ctx.fill()
  ctx.stroke()
  ctx.setLineDash([])
  // Inner border accent
  ctx.strokeStyle = 'rgba(200, 182, 142,0.20)'
  roundRect(ctx, -w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 8)
  ctx.stroke()
  ctx.restore()
}

/** Nightstand: small box with single drawer line. */
function drawNightstand(args: FurnitureDrawArgs) {
  furnitureBase(args, 3)
  const { ctx, w, h, theme } = args
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(-w / 2 + 4, 0)
  ctx.lineTo(w / 2 - 4, 0)
  ctx.stroke()
  // Handle
  ctx.fillStyle = theme.accent
  ctx.beginPath()
  ctx.arc(0, -h * 0.12, 1.2, 0, Math.PI * 2)
  ctx.fill()
}

/** Dresser: wide, multiple drawers. */
function drawDresser(args: FurnitureDrawArgs) {
  furnitureBase(args, 3)
  const { ctx, w, h, theme } = args
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  // 2 horizontal divisions = 3 drawer rows
  for (const yFrac of [-0.16, 0.16] as const) {
    ctx.beginPath()
    ctx.moveTo(-w / 2 + 4, h * yFrac)
    ctx.lineTo(w / 2 - 4, h * yFrac)
    ctx.stroke()
  }
}

/** Shoe rack: thin horizontal slots. */
function drawShoeRack(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h, theme } = args
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  for (const yFrac of [-0.25, 0, 0.25] as const) {
    ctx.beginPath()
    ctx.moveTo(-w / 2 + 3, h * yFrac)
    ctx.lineTo(w / 2 - 3, h * yFrac)
    ctx.stroke()
  }
}

/** Generic chair: rounded square + small back-bar indicator. */
function drawChair(args: FurnitureDrawArgs) {
  furnitureBase(args, 6)
  const { ctx, w, h, theme } = args
  ctx.fillStyle = theme.furnDetail
  // Backrest at top
  ctx.fillRect(-w / 2 + 4, -h / 2 + 2, w - 8, Math.max(2, h * 0.15))
}

// ─────────────────────────────────────────────────────────────────────
// Ergänzte Draufsicht-Symbole (Claude, 22.11.2026)
// Vorher fielen 64 von 97 Katalogmöbeln auf drawDefault (leeres Rechteck)
// zurück — Bad, Küchengeräte, Sessel, Schreibtische, Pflanzen … Konvention
// wie oben: lokaler Ursprung = Mitte, Rückseite oben (−h/2), Front unten.
// Dieselben Symbole erscheinen als Vorschaubild im Atelier-Katalog.
// ─────────────────────────────────────────────────────────────────────

function detail(args: FurnitureDrawArgs) {
  args.ctx.strokeStyle = args.theme.furnDetail
  args.ctx.lineWidth = 1
}

/** Wie furnitureBase, aber rund (Hocker, Stühle, Grill, Pflanzentopf). */
function roundBase(args: FurnitureDrawArgs, r: number) {
  const { ctx, selected, hovered, theme } = args
  ctx.save()
  ctx.shadowColor = theme.shadow
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 2
  ctx.fillStyle = theme.furnFill
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
  ctx.strokeStyle = selected ? theme.accent : hovered ? 'rgba(199, 162, 78,0.6)' : theme.furnStroke
  ctx.lineWidth = selected ? 2 : 1
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke()
}

/** Sessel: Rückenlehne oben, Armlehnen seitlich, eine Sitzfläche. */
function drawArmchair(args: FurnitureDrawArgs) {
  furnitureBase(args, 8)
  const { ctx, w, h, theme } = args
  const back = Math.max(3, h * 0.22), arm = Math.max(3, w * 0.15)
  ctx.fillStyle = theme.furnDetail
  roundRect(ctx, -w / 2 + 2, -h / 2 + 2, w - 4, back, 4); ctx.fill()
  roundRect(ctx, -w / 2 + 2, -h / 2 + 2, arm, h - 4, 4); ctx.fill()
  roundRect(ctx, w / 2 - 2 - arm, -h / 2 + 2, arm, h - 4, 4); ctx.fill()
  detail(args)
  roundRect(ctx, -w / 2 + arm + 4, -h / 2 + back + 3, Math.max(2, w - 2 * arm - 8), Math.max(2, h - back - 8), 4)
  ctx.stroke()
}

/** Barhocker (rund) bzw. Bürostuhl (Sitz + Lehne über Fußkreuz). */
function drawRoundSeat(args: FurnitureDrawArgs, office: boolean) {
  const { ctx, w, h, theme } = args
  const r = Math.min(w, h) / 2
  roundBase(args, r)
  detail(args)
  if (!office) { ctx.beginPath(); ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2); ctx.stroke(); return }
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); ctx.stroke()
  }
  ctx.fillStyle = theme.furnFill
  roundRect(ctx, -r * 0.55, -r * 0.35, r * 1.1, r * 0.95, r * 0.25); ctx.fill(); ctx.stroke()
  ctx.fillStyle = theme.furnDetail
  roundRect(ctx, -r * 0.6, -r * 0.72, r * 1.2, r * 0.26, r * 0.12); ctx.fill()
}

/** Schreibtisch: Platte, Rollcontainer rechts, Monitor an der Rückkante; Eckvariante als L. */
function drawDesk(args: FurnitureDrawArgs, corner: boolean) {
  furnitureBase(args, 3)
  const { ctx, w, h, theme, zoom } = args
  detail(args)
  if (corner) {
    const leg = Math.min(w, h) * 0.5
    ctx.beginPath(); ctx.moveTo(-w / 2 + 2, -h / 2 + leg); ctx.lineTo(w / 2 - leg, -h / 2 + leg); ctx.lineTo(w / 2 - leg, h / 2 - 2); ctx.stroke()
  } else {
    const ped = Math.min(w * 0.26, 45 * zoom)
    ctx.strokeRect(w / 2 - ped - 3, -h / 2 + 3, ped, h - 6)
    ctx.beginPath(); ctx.moveTo(w / 2 - ped - 3, 0); ctx.lineTo(w / 2 - 3, 0); ctx.stroke()
  }
  ctx.fillStyle = theme.furnDetail
  const mw = Math.min(w * 0.32, 62 * zoom)
  roundRect(ctx, (corner ? -w * 0.1 : -w * 0.12) - mw / 2, -h / 2 + 4, mw, Math.max(2, 4 * zoom), 1); ctx.fill()
}

/** Regal / Hochschrank: flacher Korpus mit Fachteilern. */
function drawShelf(args: FurnitureDrawArgs) {
  furnitureBase(args, 1)
  const { ctx, w, h, zoom } = args
  detail(args)
  const longSide = w >= h, L = longSide ? w : h
  const n = Math.max(2, Math.round(L / Math.max(10, 40 * zoom)))
  for (let i = 1; i < n; i++) {
    const t = -L / 2 + (L * i) / n
    ctx.beginPath()
    if (longSide) { ctx.moveTo(t, -h / 2 + 2); ctx.lineTo(t, h / 2 - 2) } else { ctx.moveTo(-w / 2 + 2, t); ctx.lineTo(w / 2 - 2, t) }
    ctx.stroke()
  }
}

/** Kühlschrank: Korpus, Türfuge vorn, Griff, Fachteilung. */
function drawFridge(args: FurnitureDrawArgs) {
  furnitureBase(args, 3)
  const { ctx, w, h, theme } = args
  detail(args)
  const seam = h / 2 - Math.max(3, h * 0.14)
  ctx.beginPath(); ctx.moveTo(-w / 2 + 2, seam); ctx.lineTo(w / 2 - 2, seam); ctx.stroke()
  roundRect(ctx, -w / 2 + w * 0.14, -h / 2 + h * 0.14, w * 0.72, seam + h / 2 - h * 0.24, 3); ctx.stroke()
  ctx.fillStyle = theme.furnDetail
  roundRect(ctx, w * 0.12, seam + 1.5, w * 0.3, Math.max(1.5, h * 0.05), 1); ctx.fill()
}

/** Herd/Kochfeld: vier Kochzonen. */
function drawCooktop(args: FurnitureDrawArgs) {
  furnitureBase(args, 3)
  const { ctx, w, h } = args
  detail(args)
  const r = Math.min(w, h) * 0.17
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    ctx.beginPath(); ctx.arc(sx * w * 0.22, sy * h * 0.2, r * (sx === sy ? 1 : 0.8), 0, Math.PI * 2); ctx.stroke()
  }
}

/** Waschmaschine/Trockner: Bullauge. */
function drawWasher(args: FurnitureDrawArgs) {
  furnitureBase(args, 4)
  const { ctx, w, h, theme } = args
  detail(args)
  const r = Math.min(w, h) * 0.3
  ctx.beginPath(); ctx.arc(0, h * 0.06, r, 0, Math.PI * 2); ctx.stroke()
  ctx.beginPath(); ctx.arc(0, h * 0.06, r * 0.62, 0, Math.PI * 2); ctx.stroke()
  ctx.fillStyle = theme.furnDetail
  ctx.fillRect(-w / 2 + 4, -h / 2 + 4, w * 0.3, Math.max(2, h * 0.08))
}

/** Geschirrspüler: Korpus mit Blende vorn und Korbraster. */
function drawDishwasher(args: FurnitureDrawArgs) {
  furnitureBase(args, 3)
  const { ctx, w, h } = args
  detail(args)
  const front = h / 2 - Math.max(3, h * 0.16)
  ctx.beginPath(); ctx.moveTo(-w / 2 + 2, front); ctx.lineTo(w / 2 - 2, front); ctx.stroke()
  for (const f of [-0.25, 0, 0.25]) { ctx.beginPath(); ctx.moveTo(w * f, -h / 2 + 4); ctx.lineTo(w * f, front - 3); ctx.stroke() }
}

/** Waschbecken / Spüle: Becken, Abfluss, Armatur an der Rückkante. */
function drawSink(args: FurnitureDrawArgs) {
  furnitureBase(args, 5)
  const { ctx, w, h, theme } = args
  detail(args)
  ctx.beginPath(); ctx.ellipse(0, h * 0.08, w * 0.34, h * 0.3, 0, 0, Math.PI * 2); ctx.stroke()
  ctx.fillStyle = theme.furnDetail
  ctx.beginPath(); ctx.arc(0, h * 0.08, Math.max(1.2, Math.min(w, h) * 0.05), 0, Math.PI * 2); ctx.fill()
  ctx.fillRect(-1.5, -h / 2 + 2, 3, Math.max(3, h * 0.2))
}

/** Badewanne: innere Wanne, Abfluss am Fußende. */
function drawBathtub(args: FurnitureDrawArgs) {
  furnitureBase(args, 6)
  const { ctx, w, h, theme } = args
  detail(args)
  const ix = Math.max(3, Math.min(w, h) * 0.12)
  roundRect(ctx, -w / 2 + ix, -h / 2 + ix, w - 2 * ix, h - 2 * ix, Math.min(w, h) * 0.3); ctx.stroke()
  ctx.fillStyle = theme.furnDetail
  const longX = w >= h
  ctx.beginPath(); ctx.arc(longX ? w / 2 - ix * 2.2 : 0, longX ? 0 : h / 2 - ix * 2.2, Math.max(1.2, Math.min(w, h) * 0.05), 0, Math.PI * 2); ctx.fill()
}

/** Dusche: Diagonalen (Gefälle) und Bodenablauf — klassisches Plansymbol. */
function drawShower(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h, theme } = args
  detail(args)
  ctx.beginPath(); ctx.moveTo(-w / 2 + 3, -h / 2 + 3); ctx.lineTo(w / 2 - 3, h / 2 - 3); ctx.moveTo(w / 2 - 3, -h / 2 + 3); ctx.lineTo(-w / 2 + 3, h / 2 - 3); ctx.stroke()
  ctx.fillStyle = theme.furnFill
  ctx.beginPath(); ctx.arc(0, 0, Math.max(2.5, Math.min(w, h) * 0.08), 0, Math.PI * 2); ctx.fill(); ctx.stroke()
}

/** WC: Spülkasten hinten, Becken als Oval davor. */
function drawToilet(args: FurnitureDrawArgs) {
  const { ctx, w, h, theme, selected, hovered } = args
  const tank = Math.max(3, h * 0.28)
  ctx.save()
  ctx.shadowColor = theme.shadow; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2
  ctx.fillStyle = theme.furnFill
  roundRect(ctx, -w / 2, -h / 2, w, tank, 3); ctx.fill()
  ctx.beginPath(); ctx.ellipse(0, -h / 2 + tank + (h - tank) / 2 - 1, w * 0.4, (h - tank) / 2, 0, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
  ctx.strokeStyle = selected ? theme.accent : hovered ? 'rgba(199, 162, 78,0.6)' : theme.furnStroke
  ctx.lineWidth = selected ? 2 : 1
  roundRect(ctx, -w / 2, -h / 2, w, tank, 3); ctx.stroke()
  ctx.beginPath(); ctx.ellipse(0, -h / 2 + tank + (h - tank) / 2 - 1, w * 0.4, (h - tank) / 2, 0, 0, Math.PI * 2); ctx.stroke()
  detail(args)
  ctx.beginPath(); ctx.ellipse(0, -h / 2 + tank + (h - tank) / 2, w * 0.24, (h - tank) * 0.3, 0, 0, Math.PI * 2); ctx.stroke()
}

/** Bidet: Oval mit Becken. */
function drawBidet(args: FurnitureDrawArgs) {
  const { ctx, w, h } = args
  roundBase({ ...args, w, h }, Math.min(w, h) / 2)
  detail(args)
  ctx.beginPath(); ctx.ellipse(0, h * 0.05, w * 0.26, h * 0.3, 0, 0, Math.PI * 2); ctx.stroke()
}

/** Pflanze: Topf + Blattwerk (leicht grün, damit sie im Plan sofort lesbar ist). */
function drawPlant(args: FurnitureDrawArgs) {
  const { ctx, w, h, selected, theme } = args
  const r = Math.min(w, h) / 2
  ctx.save()
  ctx.fillStyle = 'rgba(104, 150, 98, 0.30)'
  ctx.strokeStyle = selected ? theme.accent : 'rgba(70, 112, 66, 0.75)'
  ctx.lineWidth = selected ? 2 : 1
  ctx.beginPath()
  for (let i = 0; i < 7; i++) {
    const a = (i * 2 * Math.PI) / 7
    ctx.moveTo(Math.cos(a) * r * 0.55 + r * 0.42, Math.sin(a) * r * 0.55)
    ctx.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.42, 0, Math.PI * 2)
  }
  ctx.fill(); ctx.stroke()
  ctx.fillStyle = theme.furnFill
  ctx.strokeStyle = theme.furnStroke
  ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.restore()
}

/** Klavier: Korpus, Tastatur an der Front. */
function drawPiano(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h, theme } = args
  const kb = Math.max(3, h * 0.32)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(-w / 2 + 3, h / 2 - kb - 2, w - 6, kb)
  detail(args)
  ctx.strokeRect(-w / 2 + 3, h / 2 - kb - 2, w - 6, kb)
  ctx.fillStyle = theme.furnStroke
  const keys = Math.max(7, Math.round(w / 6))
  for (let i = 0; i < keys; i++) if (i % 7 !== 2 && i % 7 !== 6) ctx.fillRect(-w / 2 + 3 + ((i + 0.7) * (w - 6)) / keys, h / 2 - kb - 2, Math.max(1, (w - 6) / keys * 0.5), kb * 0.6)
}

/** Flügel: geschwungener Korpus, Tastatur vorn. */
function drawGrandPiano(args: FurnitureDrawArgs) {
  const { ctx, w, h, theme, selected, hovered } = args
  const kb = Math.max(3, h * 0.16)
  const body = () => {
    ctx.beginPath()
    ctx.moveTo(-w / 2, h / 2 - kb)
    ctx.lineTo(-w / 2, -h / 2 + w * 0.2)
    ctx.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + w * 0.25, -h / 2)
    ctx.quadraticCurveTo(w * 0.1, -h / 2, w * 0.05, -h * 0.05)
    ctx.quadraticCurveTo(w / 2, h * 0.05, w / 2, h / 2 - kb)
    ctx.closePath()
  }
  ctx.save(); ctx.shadowColor = theme.shadow; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2
  ctx.fillStyle = theme.furnFill; body(); ctx.fill(); ctx.restore()
  ctx.strokeStyle = selected ? theme.accent : hovered ? 'rgba(199, 162, 78,0.6)' : theme.furnStroke
  ctx.lineWidth = selected ? 2 : 1; body(); ctx.stroke()
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-w / 2, h / 2 - kb, w, kb)
  detail(args); ctx.strokeRect(-w / 2, h / 2 - kb, w, kb)
}

/** Kamin: Feuerraum vorn mit Schraffur. */
function drawFireplace(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h } = args
  detail(args)
  const bw = w * 0.56, bh = h * 0.5, x = -bw / 2, y = h / 2 - bh - 2
  ctx.strokeRect(x, y, bw, bh)
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, bw, bh); ctx.clip()
  for (let t = -bh; t < bw; t += Math.max(3, bw / 6)) { ctx.beginPath(); ctx.moveTo(x + t, y + bh); ctx.lineTo(x + t + bh, y); ctx.stroke() }
  ctx.restore()
}

/** Pool: Wasserfläche, Beckenrand, Leiter. */
function drawPool(args: FurnitureDrawArgs) {
  furnitureBase(args, 6)
  const { ctx, w, h, theme } = args
  const ix = Math.max(3, Math.min(w, h) * 0.08)
  ctx.fillStyle = 'rgba(96, 166, 205, 0.35)'
  roundRect(ctx, -w / 2 + ix, -h / 2 + ix, w - 2 * ix, h - 2 * ix, 4); ctx.fill()
  ctx.strokeStyle = 'rgba(60, 130, 170, 0.6)'; ctx.lineWidth = 1; ctx.stroke()
  ctx.strokeStyle = theme.furnStroke
  const lx = w / 2 - ix - Math.max(4, w * 0.08)
  ctx.beginPath(); ctx.moveTo(lx, -h / 2 + ix); ctx.lineTo(lx, -h / 2 + ix + h * 0.2); ctx.moveTo(lx + 4, -h / 2 + ix); ctx.lineTo(lx + 4, -h / 2 + ix + h * 0.2); ctx.stroke()
}

/** Grill: Kugelgrill mit Rost. */
function drawGrill(args: FurnitureDrawArgs) {
  const { ctx, w, h } = args
  const r = Math.min(w, h) / 2
  roundBase(args, r)
  detail(args)
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.clip()
  for (let x = -r; x <= r; x += Math.max(2.5, r / 4)) { ctx.beginPath(); ctx.moveTo(x, -r); ctx.lineTo(x, r); ctx.stroke() }
  ctx.restore()
  ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke()
}

/** Sonnenliege: Kopfteil oben, Lamellen. */
function drawSunbed(args: FurnitureDrawArgs) {
  furnitureBase(args, 6)
  const { ctx, w, h, theme } = args
  const longY = h >= w
  ctx.fillStyle = theme.furnDetail
  if (longY) roundRect(ctx, -w / 2 + 3, -h / 2 + 3, w - 6, h * 0.22, 4); else roundRect(ctx, -w / 2 + 3, -h / 2 + 3, w * 0.22, h - 6, 4)
  ctx.fill()
  detail(args)
  const n = 6
  for (let i = 1; i < n; i++) {
    ctx.beginPath()
    if (longY) { const y = -h / 2 + h * 0.25 + ((h * 0.72) * i) / n; ctx.moveTo(-w / 2 + 4, y); ctx.lineTo(w / 2 - 4, y) }
    else { const x = -w / 2 + w * 0.25 + ((w * 0.72) * i) / n; ctx.moveTo(x, -h / 2 + 4); ctx.lineTo(x, h / 2 - 4) }
    ctx.stroke()
  }
}

/** Babybett: Matratze, Gitterstäbe an den Längsseiten. */
/** Treppe: Trittstufen quer zur Laufrichtung, Lauflinie mit Pfeil nach oben (Runde 9). */
function drawStairs(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h } = args
  detail(args)
  const longY = h >= w, L = longY ? h : w, n = 16
  for (let i = 1; i < n; i++) {
    const t = -L / 2 + (L * i) / n
    ctx.beginPath()
    if (longY) { ctx.moveTo(-w / 2, t); ctx.lineTo(w / 2, t) } else { ctx.moveTo(t, -h / 2); ctx.lineTo(t, h / 2) }
    ctx.stroke()
  }
  ctx.beginPath()
  if (longY) { ctx.moveTo(0, L / 2 - 6); ctx.lineTo(0, -L / 2 + 8); ctx.moveTo(-4, -L / 2 + 14); ctx.lineTo(0, -L / 2 + 8); ctx.lineTo(4, -L / 2 + 14) }
  else { ctx.moveTo(-L / 2 + 6, 0); ctx.lineTo(L / 2 - 8, 0); ctx.moveTo(L / 2 - 14, -4); ctx.lineTo(L / 2 - 8, 0); ctx.lineTo(L / 2 - 14, 4) }
  ctx.stroke()
}

function drawCrib(args: FurnitureDrawArgs) {
  furnitureBase(args, 3)
  const { ctx, w, h } = args
  detail(args)
  const longY = h >= w, L = longY ? h : w
  const n = Math.max(4, Math.round(L / 6))
  for (let i = 1; i < n; i++) {
    const t = -L / 2 + (L * i) / n
    ctx.beginPath()
    if (longY) { ctx.moveTo(-w / 2 + 1, t); ctx.lineTo(-w / 2 + 4, t); ctx.moveTo(w / 2 - 4, t); ctx.lineTo(w / 2 - 1, t) }
    else { ctx.moveTo(t, -h / 2 + 1); ctx.lineTo(t, -h / 2 + 4); ctx.moveTo(t, h / 2 - 4); ctx.lineTo(t, h / 2 - 1) }
    ctx.stroke()
  }
  roundRect(ctx, -w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 3); ctx.stroke()
}

/** Leuchte (Pendel-, Tisch-, Deckenleuchte): Kreis mit Leuchtenkreuz. */
function drawLamp(args: FurnitureDrawArgs) {
  const { ctx, w, h } = args
  const r = Math.min(w, h) / 2
  roundBase(args, r)
  detail(args)
  const k = r * 0.7071
  ctx.beginPath(); ctx.moveTo(-k, -k); ctx.lineTo(k, k); ctx.moveTo(k, -k); ctx.lineTo(-k, k); ctx.stroke()
}

// ── Wandobjekte & Kleinteile (Claude, 22.11.2026 · Runde 2) ─────────────
// Dünne Wandobjekte (Tiefe 4–10 cm) sind im Plan nur ein Strich. Damit sie
// lesbar bleiben, zeichnen sie vor der Wand (Front = +h/2, Raumseite) ein
// kleines, blasses Zeichen. Wie weit es in den Raum reicht, liefert
// glyphFrontReach — der Katalog passt das Vorschaubild damit vollständig ein.

type WallKind = 'art' | 'mirror' | 'screen' | 'neon' | 'moss' | 'intercom' | 'hooks' | 'towel' | 'heat' | 'door'
const WALL_KINDS: Array<[RegExp, WallKind, number]> = [
  [/^wall-art/i, 'art', 0.3],
  [/^mirror/i, 'mirror', 0.3],
  [/^wall-screen/i, 'screen', 0.34],
  [/^neon-sign/i, 'neon', 0.5],
  [/^moss-wall/i, 'moss', 0.3],
  [/^intercom/i, 'intercom', 1],
  [/^coat-rail/i, 'hooks', 0.2],
  [/^towel-rail/i, 'towel', 0.24],
  [/^towel-radiator/i, 'heat', 0.3],
  [/^entrance-door/i, 'door', 0.92],
]

/** Wie weit (px, lokales Maß) das Symbol vor der Front (+h/2) zeichnet. */
export function glyphFrontReach(furnitureId: string, w: number): number {
  for (const [re, , f] of WALL_KINDS) if (re.test(furnitureId)) return w * f
  return 0
}

function drawWallItem(args: FurnitureDrawArgs, kind: WallKind, f: number) {
  const { ctx, w, h, theme } = args
  if (kind !== 'door') furnitureBase(args, 1.5)
  const y0 = h / 2, R = w * f
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = theme.furnDetail
  ctx.lineWidth = 1
  switch (kind) {
    case 'art': {
      // Gerahmtes Bild mit Bergsilhouette und Sonne
      const bw = w * 0.46, bh = R * 0.72, x = -bw / 2, y = y0 + R * 0.16
      ctx.strokeRect(x, y, bw, bh)
      ctx.beginPath()
      ctx.moveTo(x + bw * 0.08, y + bh * 0.86)
      ctx.lineTo(x + bw * 0.36, y + bh * 0.42)
      ctx.lineTo(x + bw * 0.55, y + bh * 0.66)
      ctx.lineTo(x + bw * 0.72, y + bh * 0.5)
      ctx.lineTo(x + bw * 0.92, y + bh * 0.86)
      ctx.stroke()
      ctx.beginPath(); ctx.arc(x + bw * 0.74, y + bh * 0.26, Math.max(0.8, bh * 0.1), 0, Math.PI * 2); ctx.stroke()
      break
    }
    case 'mirror': {
      // Spiegelfläche mit zwei Glanzstrichen
      const bw = w * 0.5, bh = R * 0.72, x = -bw / 2, y = y0 + R * 0.16
      ctx.strokeStyle = 'rgba(96, 140, 170, 0.75)'
      roundRect(ctx, x, y, bw, bh, Math.min(4, bh * 0.2)); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x + bw * 0.22, y + bh * 0.78); ctx.lineTo(x + bw * 0.46, y + bh * 0.22)
      ctx.moveTo(x + bw * 0.42, y + bh * 0.8); ctx.lineTo(x + bw * 0.6, y + bh * 0.38)
      ctx.stroke()
      break
    }
    case 'screen': {
      // Projektionskegel vom Raum auf die Wand
      ctx.strokeStyle = theme.accent
      ctx.globalAlpha = 0.65
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(-w / 2 + 2, y0); ctx.lineTo(0, y0 + R)
      ctx.moveTo(w / 2 - 2, y0); ctx.lineTo(0, y0 + R)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = theme.accent
      ctx.beginPath(); ctx.arc(0, y0 + R, Math.max(1.5, R * 0.07), 0, Math.PI * 2); ctx.fill()
      break
    }
    case 'neon': {
      // Leuchtende Schlangenlinie
      ctx.strokeStyle = theme.accent
      ctx.lineWidth = Math.max(1.2, R * 0.09)
      ctx.shadowColor = theme.accent
      ctx.shadowBlur = 6
      ctx.beginPath()
      const n = 3, x0 = -w * 0.36, span = w * 0.72, yy = y0 + R * 0.5, a = R * 0.26
      ctx.moveTo(x0, yy)
      for (let i = 0; i < n; i++) {
        const xa = x0 + (span * (i + 0.5)) / n, xb = x0 + (span * (i + 1)) / n
        ctx.quadraticCurveTo(xa, yy + (i % 2 ? a : -a), xb, yy)
      }
      ctx.stroke()
      break
    }
    case 'moss': {
      // Moospolster: Blätterbüschel vor der Wand
      ctx.fillStyle = 'rgba(104, 150, 98, 0.32)'
      ctx.strokeStyle = 'rgba(70, 112, 66, 0.75)'
      const r = Math.max(1.5, R * 0.3)
      for (const [fx, fy] of [[-0.3, 0.42], [-0.1, 0.58], [0.1, 0.4], [0.3, 0.56]] as const) {
        ctx.beginPath(); ctx.arc(w * fx, y0 + R * fy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      }
      break
    }
    case 'intercom': {
      // Sprechstelle: Lautsprecherpunkte und Klingeltaste
      const bw = w * 0.9, bh = R * 0.8, x = -bw / 2, y = y0 + R * 0.12
      roundRect(ctx, x, y, bw, bh, Math.min(3, bw * 0.2)); ctx.stroke()
      ctx.fillStyle = theme.furnDetail
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * bw * 0.22, y + bh * 0.32, Math.max(0.6, bw * 0.06), 0, Math.PI * 2); ctx.fill() }
      ctx.strokeStyle = theme.accent
      ctx.beginPath(); ctx.arc(0, y + bh * 0.7, Math.max(0.8, bw * 0.14), 0, Math.PI * 2); ctx.stroke()
      break
    }
    case 'hooks': {
      // Garderobenhaken in den Raum
      const n = Math.max(3, Math.min(7, Math.round(w / 14)))
      ctx.fillStyle = theme.furnDetail
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (w * (i + 0.5)) / n
        ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + R * 0.75); ctx.stroke()
        ctx.beginPath(); ctx.arc(x, y0 + R * 0.75, Math.max(0.8, R * 0.12), 0, Math.PI * 2); ctx.fill()
      }
      break
    }
    case 'towel': {
      // U-förmige Stange mit Handtuch
      const x0 = -w * 0.42, x1 = w * 0.42, yy = y0 + R * 0.7
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, yy); ctx.lineTo(x1, yy); ctx.lineTo(x1, y0); ctx.stroke()
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.fillRect(-w * 0.26, yy - R * 0.22, w * 0.52, R * 0.36)
      ctx.strokeRect(-w * 0.26, yy - R * 0.22, w * 0.52, R * 0.36)
      break
    }
    case 'heat': {
      // Wärmewellen vor dem Heizkörper
      ctx.strokeStyle = 'rgba(196, 110, 70, 0.7)'
      for (const fx of [-0.25, 0, 0.25]) {
        const x = w * fx
        ctx.beginPath()
        ctx.moveTo(x, y0 + R * 0.12)
        ctx.bezierCurveTo(x + R * 0.18, y0 + R * 0.35, x - R * 0.18, y0 + R * 0.55, x, y0 + R * 0.88)
        ctx.stroke()
      }
      break
    }
    case 'door': {
      // Türblatt mit Aufschlagbogen — das Normsymbol aus dem Bauplan
      const { selected, hovered } = args
      const frame = Math.max(1.5, w * 0.04)
      ctx.fillStyle = theme.furnFill
      ctx.strokeStyle = selected ? theme.accent : hovered ? 'rgba(199, 162, 78,0.6)' : theme.furnStroke
      ctx.lineWidth = selected ? 2 : 1
      ctx.fillRect(-w / 2, -h / 2, frame, h); ctx.strokeRect(-w / 2, -h / 2, frame, h)
      ctx.fillRect(w / 2 - frame, -h / 2, frame, h); ctx.strokeRect(w / 2 - frame, -h / 2, frame, h)
      const hx = -w / 2 + frame, L = w - 2 * frame
      ctx.lineWidth = selected ? 2.5 : 1.8
      ctx.beginPath(); ctx.moveTo(hx, y0); ctx.lineTo(hx, y0 + L); ctx.stroke()
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath(); ctx.arc(hx, y0, L, Math.PI / 2, 0, true); ctx.stroke()
      ctx.setLineDash([])
      break
    }
  }
  ctx.restore()
}

/** Fell-Teppich: weiche, unregelmäßige Kontur. */
function drawFurRug(args: FurnitureDrawArgs) {
  const { ctx, w, h, selected, theme } = args
  ctx.save()
  ctx.fillStyle = 'rgba(214, 200, 172, 0.30)'
  ctx.strokeStyle = selected ? theme.accent : 'rgba(176, 156, 118, 0.65)'
  ctx.lineWidth = selected ? 2 : 1.2
  ctx.beginPath()
  const n = 28
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2
    const k = 1 + 0.07 * Math.sin(a * 5) + 0.05 * Math.sin(a * 3 + 1.3)
    const x = Math.cos(a) * (w / 2) * k * 0.96, y = Math.sin(a) * (h / 2) * k * 0.96
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
  }
  ctx.closePath(); ctx.fill(); ctx.stroke()
  ctx.restore()
}

/** Bodenvase: runder Fuß, Öffnung, ein paar Zweige. */
function drawFloorVase(args: FurnitureDrawArgs) {
  const { ctx, w, h } = args
  const r = Math.min(w, h) / 2
  roundBase(args, r)
  detail(args)
  ctx.beginPath(); ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2); ctx.stroke()
  ctx.strokeStyle = 'rgba(70, 112, 66, 0.75)'
  for (const a of [-2.2, -1.2, -0.2, 0.9, 2.0]) {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92); ctx.stroke()
  }
}

/** Lichterzweige: Zweige im Topf, warme Lichtpunkte. */
function drawBranchLights(args: FurnitureDrawArgs) {
  const { ctx, w, h, theme } = args
  const r = Math.min(w, h) / 2
  roundBase(args, r * 0.42)
  detail(args)
  ctx.fillStyle = theme.accent
  for (const a of [-2.6, -1.7, -0.8, 0.1, 1.0, 1.9, 2.8]) {
    const ex = Math.cos(a) * r * 0.95, ey = Math.sin(a) * r * 0.95
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42); ctx.lineTo(ex, ey); ctx.stroke()
    ctx.beginPath(); ctx.arc(ex, ey, Math.max(0.8, r * 0.07), 0, Math.PI * 2); ctx.fill()
  }
}

/** Gymnastikringe: zwei Ringe an Gurten (von oben gesehen). */
function drawGymRings(args: FurnitureDrawArgs) {
  const { ctx, w, h, selected, theme } = args
  const r = Math.min(w / 4, h / 2) * 0.82
  ctx.save()
  ctx.strokeStyle = selected ? theme.accent : theme.furnStroke
  ctx.lineWidth = Math.max(1.4, r * 0.28)
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc((s * w) / 4, 0, r, 0, Math.PI * 2); ctx.stroke() }
  ctx.restore()
}

/** Schuhkarton: Deckel mit Falz. */
function drawShoeBox(args: FurnitureDrawArgs) {
  furnitureBase(args, 2)
  const { ctx, w, h } = args
  detail(args)
  const i = Math.max(2, Math.min(w, h) * 0.12)
  ctx.strokeRect(-w / 2 + i, -h / 2 + i, w - 2 * i, h - 2 * i)
  ctx.beginPath(); ctx.moveTo(-w / 2 + i, 0); ctx.lineTo(w / 2 - i, 0); ctx.stroke()
}

/** Default fallback — same as table but without legs. */
function drawDefault(args: FurnitureDrawArgs) {
  furnitureBase(args, 4)
}

/** Furniture-id → renderer map. Order matters for prefix matching. */
const FURNITURE_RENDERERS: Array<[RegExp, (a: FurnitureDrawArgs) => void]> = [
  [/^sofa/i,           drawSofa],
  [/^bed/i,            drawBed],
  [/^table-coffee/i,   drawCoffeeTable],
  [/^table/i,          drawTable],
  [/^wardrobe/i,       drawWardrobe],
  [/^kitchen/i,        drawKitchenRow],
  [/^tv-sideboard|^sideboard/i, drawSideboard],
  [/^rug/i,            drawRug],
  [/^nightstand/i,     drawNightstand],
  [/^dresser|^kommode/i, drawDresser],
  [/^shoe/i,           drawShoeRack],
  [/^chair|^stuhl/i,   drawChair],
  // Ergänzt 22.11.2026 — vorher alle drawDefault
  [/^armchair|^lounge-chair/i, drawArmchair],
  [/^barstool/i,       (a) => drawRoundSeat(a, false)],
  [/^office-chair/i,   (a) => drawRoundSeat(a, true)],
  [/^desk-corner/i,    (a) => drawDesk(a, true)],
  [/^desk/i,           (a) => drawDesk(a, false)],
  [/^bookshelf|^wall-shelf|^bath-cabinet/i, drawShelf],
  [/^tv-stand/i,       drawSideboard],
  [/^fridge/i,         drawFridge],
  [/^oven|^cooktop|^hob/i, drawCooktop],
  [/^washing-machine|^washer|^dryer/i, drawWasher],
  [/^dishwasher/i,     drawDishwasher],
  [/^sink/i,           drawSink],
  [/^bathtub/i,        drawBathtub],
  [/^shower/i,         drawShower],
  [/^toilet/i,         drawToilet],
  [/^bidet/i,          drawBidet],
  [/^plant/i,          drawPlant],
  [/^grand-piano/i,    drawGrandPiano],
  [/^piano/i,          drawPiano],
  [/^fireplace/i,      drawFireplace],
  [/^pool/i,           drawPool],
  [/^grill/i,          drawGrill],
  [/^sunbed/i,         drawSunbed],
  [/^crib/i,           drawCrib],
  [/^stairs/i,         drawStairs],
  [/^pendant-lamp|^dome-lamp|^ceiling-panel/i, drawLamp],
  [/^outdoor-table/i,  drawTable],
  // Runde 2 — Wandobjekte und Kleinteile
  ...WALL_KINDS.map(([re, kind, f]) => [re, (a: FurnitureDrawArgs) => drawWallItem(a, kind, f)] as [RegExp, (a: FurnitureDrawArgs) => void]),
  [/^bath-mat/i,       drawRug],
  [/^fur-rug/i,        drawFurRug],
  [/^vase-floor/i,     drawFloorVase],
  [/^branch-lights/i,  drawBranchLights],
  [/^gym-rings/i,      drawGymRings],
  [/^jordan-box/i,     drawShoeBox],
]

export function drawFurnitureGlyph(
  ctx: CanvasRenderingContext2D,
  furnitureId: string,
  w: number, h: number,
  selected: boolean, hovered: boolean,
  theme: Theme, zoom: number,
) {
  const args: FurnitureDrawArgs = { ctx, w, h, selected, hovered, theme, zoom }
  for (const [re, fn] of FURNITURE_RENDERERS) {
    if (re.test(furnitureId)) {
      fn(args)
      return
    }
  }
  drawDefault(args)
}

// ─────────────────────────────────────────────────────────────────────
// Devices — category-aware glyphs in a circular tile
// ─────────────────────────────────────────────────────────────────────

/** Per-category color for the device pin ring. */
export const DEVICE_COLORS: Record<string, string> = {
  light:      '#FFC44D',
  switch:     '#7E93B5',
  outlet:     '#7E93B5',
  blind:      '#5BB8FF',
  climate:    '#5BD6C0',
  lock:       '#E6CC86',
  speaker:    '#A78BFF',
  camera:     '#FF6B6B',
  alarm:      '#FF6B6B',
  tv:         '#A78BFF',
  appliance:  '#9AA7B8',
  irrigation: '#2EE59D',
  sensor:     '#E8C879',
  hub:        '#C7A24E',
  other:      '#8B8478',
}

/** Per-device glyph dispatcher (v26). Checks for an exact `deviceId`
 *  match first — so a SwitchBot lock looks different from a Nuki lock —
 *  then falls back to the category glyph. Operates in local frame,
 *  centered at (0,0), with radius `r`. */
function drawDeviceGlyph(
  ctx: CanvasRenderingContext2D,
  deviceId: string | undefined,
  category: string,
  r: number,
  on: boolean | null,
) {
  ctx.lineWidth = Math.max(1.2, r * 0.13)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (deviceId) {
    const id = deviceId.toLowerCase()

    // ── Philips Hue bulbs ──────────────────────────────────────────
    if (id.startsWith('hue-e27') || id.startsWith('hue-bulb') || id.startsWith('hue-go')) {
      ctx.beginPath()
      ctx.arc(0, -r * 0.08, r * 0.38, 0, Math.PI * 2)
      if (on) ctx.fill(); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-r * 0.15, r * 0.31); ctx.lineTo(r * 0.15, r * 0.31)
      ctx.moveTo(-r * 0.10, r * 0.44); ctx.lineTo(r * 0.10, r * 0.44)
      ctx.stroke()
      return
    }
    // ── Light strips (Hue / Govee / SwitchBot) ─────────────────────
    if (id.includes('lightstrip') || id.includes('strip') || id.includes('led-strip') || id.includes('gradient')) {
      ctx.beginPath()
      ctx.moveTo(-r * 0.55, 0)
      for (let i = 0; i < 5; i++) {
        ctx.lineTo(-r * 0.55 + (i + 0.5) * r * 0.22, i % 2 === 0 ? -r * 0.28 : r * 0.28)
        ctx.lineTo(-r * 0.55 + (i + 1) * r * 0.22, 0)
      }
      ctx.stroke()
      return
    }
    // ── Sonos speakers ─────────────────────────────────────────────
    if (id.startsWith('sonos')) {
      const w = r * 0.62, h = r * 0.95
      ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.stroke()
      for (const rr of [r * 0.14, r * 0.27] as const) {
        ctx.beginPath(); ctx.arc(0, 0, rr, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke()
      }
      return
    }
    // ── Echo / Alexa speakers ──────────────────────────────────────
    if (id.startsWith('echo') || id.includes('alexa')) {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2)
      if (on) ctx.fill(); else ctx.stroke()
      return
    }
    // ── HomePod ────────────────────────────────────────────────────
    if (id.includes('homepod')) {
      ctx.beginPath()
      ctx.moveTo(-r * 0.32, -r * 0.42)
      ctx.quadraticCurveTo(-r * 0.42, 0, -r * 0.32, r * 0.42)
      ctx.lineTo(r * 0.32, r * 0.42)
      ctx.quadraticCurveTo(r * 0.42, 0, r * 0.32, -r * 0.42)
      ctx.closePath(); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, -r * 0.05, r * 0.14, 0, Math.PI * 2)
      if (on) ctx.fill(); else ctx.stroke()
      return
    }
    // ── Nuki smart lock ────────────────────────────────────────────
    if (id.startsWith('nuki')) {
      ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 6
        i === 0 ? ctx.moveTo(Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48)
                : ctx.lineTo(Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48)
      }
      ctx.closePath(); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, 0, r * 0.13, 0, Math.PI * 2); ctx.fill()
      ctx.beginPath(); ctx.moveTo(0, r * 0.13); ctx.lineTo(0, r * 0.34); ctx.stroke()
      return
    }
    // ── Lockin G30 — fingerprint pattern ───────────────────────────
    if (id.startsWith('lockin')) {
      for (const fr of [r * 0.15, r * 0.28, r * 0.42] as const) {
        ctx.beginPath(); ctx.arc(0, r * 0.1, fr, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke()
      }
      ctx.beginPath(); ctx.arc(0, r * 0.1, r * 0.06, 0, Math.PI * 2); ctx.fill()
      return
    }
    // ── SwitchBot Lock — square + turn arrow ───────────────────────
    if (id.includes('lock') && id.includes('switchbot')) {
      ctx.beginPath(); ctx.rect(-r * 0.40, -r * 0.45, r * 0.80, r * 0.90); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, -r * 0.05, r * 0.22, -Math.PI * 0.7, Math.PI * 0.2); ctx.stroke()
      const ax = Math.cos(Math.PI * 0.2) * r * 0.22, ay = Math.sin(Math.PI * 0.2) * r * 0.22
      ctx.beginPath(); ctx.moveTo(ax, ay)
      ctx.lineTo(ax + r * 0.12, ay - r * 0.08); ctx.lineTo(ax + r * 0.05, ay + r * 0.13); ctx.fill()
      return
    }
    // ── Hubs / bridges (SwitchBot, Hue, generic) ───────────────────
    if (id.includes('hub') || id.includes('bridge') || id.includes('dirigera') || id.includes('gateway')) {
      ctx.beginPath(); ctx.rect(-r * 0.45, -r * 0.35, r * 0.90, r * 0.70); ctx.stroke()
      for (const rr of [r * 0.16, r * 0.29, r * 0.42] as const) {
        ctx.beginPath(); ctx.arc(0, r * 0.25, rr, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke()
      }
      return
    }
    // ── SwitchBot Bot — robot pressing button ──────────────────────
    if (id === 'switchbot-bot') {
      ctx.beginPath(); ctx.rect(-r * 0.35, -r * 0.45, r * 0.70, r * 0.55); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, r * 0.1); ctx.lineTo(0, r * 0.4)
      ctx.moveTo(-r * 0.15, r * 0.4); ctx.lineTo(r * 0.15, r * 0.4)
      ctx.stroke()
      return
    }
    // ── Curtain / blind motors ─────────────────────────────────────
    if (id.includes('curtain') || id.includes('roller') || id.includes('blind')) {
      ctx.beginPath()
      ctx.moveTo(-r * 0.55, -r * 0.45); ctx.lineTo(r * 0.55, -r * 0.45); ctx.stroke()
      ctx.beginPath()
      ctx.quadraticCurveTo(-r * 0.45, r * 0.0, -r * 0.30, r * 0.45)
      ctx.moveTo(-r * 0.10, -r * 0.45)
      ctx.quadraticCurveTo(-r * 0.0, r * 0.0, r * 0.10, r * 0.45)
      ctx.moveTo(r * 0.30, -r * 0.45)
      ctx.quadraticCurveTo(r * 0.40, r * 0.0, r * 0.50, r * 0.45)
      ctx.stroke()
      return
    }
    // ── Govee Glide Hexa — hexagon panel ───────────────────────────
    if (id.includes('hexa') || id.includes('hexagon')) {
      ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        i === 0 ? ctx.moveTo(Math.cos(a) * r * 0.50, Math.sin(a) * r * 0.50)
                : ctx.lineTo(Math.cos(a) * r * 0.50, Math.sin(a) * r * 0.50)
      }
      ctx.closePath()
      if (on) ctx.fill(); ctx.stroke()
      return
    }
    // ── Floor / table lamps ────────────────────────────────────────
    if (id.includes('floor-lamp') || id.includes('table-lamp') || id.includes('lamp')) {
      ctx.beginPath(); ctx.moveTo(0, r * 0.55); ctx.lineTo(0, -r * 0.25); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-r * 0.42, -r * 0.25)
      ctx.quadraticCurveTo(-r * 0.28, -r * 0.55, 0, -r * 0.55)
      ctx.quadraticCurveTo(r * 0.28, -r * 0.55, r * 0.42, -r * 0.25)
      ctx.closePath()
      if (on) ctx.fill(); ctx.stroke()
      return
    }
    // ── Outdoor / string lights ────────────────────────────────────
    if (id.includes('outdoor') || id.includes('string') || id.includes('permanent')) {
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath()
        ctx.arc(i * r * 0.22, i % 2 === 0 ? -r * 0.1 : r * 0.1, r * 0.10, 0, Math.PI * 2)
        if (on) ctx.fill(); else ctx.stroke()
      }
      ctx.beginPath()
      ctx.moveTo(-r * 0.44, -r * 0.1)
      for (let i = -2; i <= 2; i++) ctx.lineTo(i * r * 0.22, i % 2 === 0 ? -r * 0.1 : r * 0.1)
      ctx.stroke()
      return
    }
    // ── Osaio / Arenti / Ring / Blink cameras — bullet cam ─────────
    if (id.startsWith('osaio') || id.startsWith('arenti') || id.startsWith('ring') || id.startsWith('blink') || id.includes('doorbell')) {
      ctx.beginPath()
      ctx.moveTo(-r * 0.50, -r * 0.22); ctx.lineTo(r * 0.25, -r * 0.22)
      ctx.arc(r * 0.25, 0, r * 0.22, -Math.PI / 2, Math.PI / 2)
      ctx.lineTo(-r * 0.50, r * 0.22); ctx.closePath(); ctx.stroke()
      ctx.beginPath(); ctx.arc(r * 0.25, 0, r * 0.10, 0, Math.PI * 2); ctx.fill()
      return
    }
    // ── Aqara FP2 / mmWave presence — radar fan ────────────────────
    if (id.includes('fp2') || id.includes('mmwave') || id.includes('presence')) {
      for (const a of [Math.PI * 1.1, Math.PI * 1.3, Math.PI * 1.5, Math.PI * 1.7, Math.PI * 1.9] as const) {
        ctx.beginPath()
        ctx.moveTo(0, r * 0.3)
        ctx.lineTo(Math.cos(a) * r * 0.55, r * 0.3 + Math.sin(a) * r * 0.55)
        ctx.stroke()
      }
      ctx.beginPath(); ctx.arc(0, r * 0.3, r * 0.08, 0, Math.PI * 2); ctx.fill()
      return
    }
    // ── Plugs / energy (Eve, Shelly, smart plugs) — bolt in circle ─
    if (id.includes('plug') || id.includes('energy') || id.startsWith('shelly')) {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(r * 0.10, -r * 0.38); ctx.lineTo(-r * 0.08, r * 0.04)
      ctx.lineTo(r * 0.08, r * 0.04); ctx.lineTo(-r * 0.10, r * 0.38)
      ctx.stroke()
      return
    }
    // ── Thermostats / radiator valves (Eve Thermo, tado, Nest) ─────
    if (id.includes('thermo') || id.startsWith('tado') || id.includes('nest') || id.includes('radiator')) {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2); ctx.stroke()
      const pct = on === true ? 0.75 : 0.35
      ctx.beginPath(); ctx.arc(0, 0, r * 0.30, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, 0, r * 0.08, 0, Math.PI * 2); ctx.fill()
      return
    }
    // ── Smoke / CO detectors (Bosch TwinGuard) ─────────────────────
    if (id.includes('twinguard') || id.includes('smoke') || id.includes('twinkle')) {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.50, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, -r * 0.10, r * 0.26, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, r * 0.18); ctx.lineTo(0, r * 0.34); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, r * 0.40, r * 0.035, 0, Math.PI * 2); ctx.fill()
      return
    }
    // ── Wall switches (Smart Life / Tuya / generic switch) ─────────
    if (id.includes('switch') && !id.includes('smartthings')) {
      ctx.beginPath(); ctx.rect(-r * 0.45, -r * 0.50, r * 0.90, r * 1.00); ctx.stroke()
      const count = id.includes('2g') || id.includes('double') ? 2 : 1
      for (let i = 0; i < count; i++) {
        const bx = count === 1 ? 0 : (i === 0 ? -r * 0.18 : r * 0.18)
        ctx.beginPath(); ctx.rect(bx - r * 0.14, -r * 0.24, r * 0.28, r * 0.48); ctx.stroke()
      }
      return
    }
    // ── Motion / contact sensors ───────────────────────────────────
    if (id.includes('motion') || id.includes('contact') || id.includes('door-window') || id.includes('pir')) {
      // Walking-figure dot + waves
      ctx.beginPath(); ctx.arc(-r * 0.2, -r * 0.2, r * 0.12, 0, Math.PI * 2)
      if (on) ctx.fill(); else ctx.stroke()
      for (const rr of [r * 0.25, r * 0.42] as const) {
        ctx.beginPath(); ctx.arc(-r * 0.2, -r * 0.2, rr, -Math.PI * 0.1, Math.PI * 0.5); ctx.stroke()
      }
      return
    }
    // ── Meter / temp+humidity (SwitchBot Meter) ────────────────────
    if (id.includes('meter') || id.includes('thermometer') || id.includes('hygro')) {
      ctx.beginPath(); ctx.rect(-r * 0.40, -r * 0.42, r * 0.80, r * 0.84); ctx.stroke()
      ctx.beginPath(); ctx.rect(-r * 0.26, -r * 0.24, r * 0.52, r * 0.30); ctx.stroke()
      return
    }
  }

  drawCategoryGlyph(ctx, category, r, on)
}

/** Glyph drawing per category — operates in local frame, centered at (0,0),
 *  with radius = `r`. Stroke color is supplied by caller. */
function drawCategoryGlyph(
  ctx: CanvasRenderingContext2D,
  category: string,
  r: number,
  on: boolean | null,
) {
  ctx.lineWidth = Math.max(1.2, r * 0.13)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  switch (category) {
    case 'light': {
      // Lightbulb: rounded top + thin base lines
      ctx.beginPath()
      ctx.arc(0, -r * 0.1, r * 0.45, Math.PI * 1.05, Math.PI * 1.95)
      ctx.lineTo(r * 0.18, r * 0.35)
      ctx.lineTo(-r * 0.18, r * 0.35)
      ctx.closePath()
      if (on) ctx.fill()
      ctx.stroke()
      // Base ridges
      ctx.beginPath()
      ctx.moveTo(-r * 0.18, r * 0.45)
      ctx.lineTo(r * 0.18, r * 0.45)
      ctx.moveTo(-r * 0.13, r * 0.55)
      ctx.lineTo(r * 0.13, r * 0.55)
      ctx.stroke()
      return
    }
    case 'switch': {
      // Toggle switch frame
      const w = r * 0.9, h = r * 0.55
      ctx.beginPath()
      ctx.rect(-w / 2, -h / 2, w, h)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(on ? w / 2 - h / 2 : -w / 2 + h / 2, 0, h * 0.4, 0, Math.PI * 2)
      ctx.fill()
      return
    }
    case 'outlet': {
      // Two pin holes
      ctx.beginPath()
      ctx.arc(-r * 0.25, 0, r * 0.10, 0, Math.PI * 2)
      ctx.arc( r * 0.25, 0, r * 0.10, 0, Math.PI * 2)
      ctx.fill()
      // Outline
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2)
      ctx.stroke()
      return
    }
    case 'blind': {
      // Horizontal slats
      for (const yy of [-r * 0.4, -r * 0.15, r * 0.1, r * 0.35] as const) {
        ctx.beginPath()
        ctx.moveTo(-r * 0.55, yy)
        ctx.lineTo(r * 0.55, yy)
        ctx.stroke()
      }
      return
    }
    case 'climate': {
      // Thermometer: bulb + stem
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.5)
      ctx.lineTo(0, r * 0.2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0, r * 0.32, r * 0.22, 0, Math.PI * 2)
      ctx.fill()
      // Tick lines
      for (const yy of [-r * 0.3, -r * 0.1, r * 0.05] as const) {
        ctx.beginPath()
        ctx.moveTo(r * 0.06, yy); ctx.lineTo(r * 0.18, yy)
        ctx.stroke()
      }
      return
    }
    case 'lock': {
      // Padlock: shackle + body
      ctx.beginPath()
      ctx.arc(0, -r * 0.15, r * 0.30, Math.PI, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.rect(-r * 0.40, -r * 0.05, r * 0.80, r * 0.55)
      if (on) ctx.fill()
      ctx.stroke()
      // Keyhole
      ctx.beginPath()
      ctx.arc(0, r * 0.18, r * 0.06, 0, Math.PI * 2)
      ctx.fill()
      return
    }
    case 'speaker': {
      // Speaker box + cone
      ctx.beginPath()
      ctx.rect(-r * 0.45, -r * 0.55, r * 0.90, r * 1.10)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.08, 0, Math.PI * 2)
      ctx.fill()
      return
    }
    case 'camera': {
      // Camera body + lens
      ctx.beginPath()
      ctx.rect(-r * 0.50, -r * 0.30, r * 1.00, r * 0.60)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(r * 0.18, 0, r * 0.18, 0, Math.PI * 2)
      ctx.fill()
      // Top notch
      ctx.beginPath()
      ctx.rect(-r * 0.40, -r * 0.42, r * 0.30, r * 0.12)
      ctx.fill()
      return
    }
    case 'alarm': {
      // Bell
      ctx.beginPath()
      ctx.moveTo(-r * 0.40, r * 0.20)
      ctx.lineTo(r * 0.40, r * 0.20)
      ctx.lineTo(r * 0.30, r * 0.05)
      ctx.quadraticCurveTo(r * 0.30, -r * 0.45, 0, -r * 0.45)
      ctx.quadraticCurveTo(-r * 0.30, -r * 0.45, -r * 0.30, r * 0.05)
      ctx.closePath()
      ctx.stroke()
      // Clapper
      ctx.beginPath()
      ctx.arc(0, r * 0.34, r * 0.08, 0, Math.PI * 2)
      ctx.fill()
      return
    }
    case 'tv': {
      // Screen
      ctx.beginPath()
      ctx.rect(-r * 0.55, -r * 0.35, r * 1.10, r * 0.70)
      ctx.stroke()
      // Stand
      ctx.beginPath()
      ctx.moveTo(-r * 0.18, r * 0.45); ctx.lineTo(r * 0.18, r * 0.45)
      ctx.stroke()
      return
    }
    case 'appliance': {
      // Generic box with knob
      ctx.beginPath()
      ctx.rect(-r * 0.50, -r * 0.50, r * 1.00, r * 1.00)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(r * 0.20, -r * 0.20, r * 0.08, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.rect(-r * 0.35, r * 0.05, r * 0.40, r * 0.35)
      ctx.stroke()
      return
    }
    case 'irrigation': {
      // Water drop
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.5)
      ctx.bezierCurveTo(r * 0.45, -r * 0.05, r * 0.30, r * 0.45, 0, r * 0.45)
      ctx.bezierCurveTo(-r * 0.30, r * 0.45, -r * 0.45, -r * 0.05, 0, -r * 0.5)
      ctx.closePath()
      ctx.stroke()
      return
    }
    case 'sensor': {
      // Wave/radar arcs
      for (const rr of [r * 0.20, r * 0.36, r * 0.52] as const) {
        ctx.beginPath()
        ctx.arc(0, r * 0.20, rr, Math.PI * 1.15, Math.PI * 1.85)
        ctx.stroke()
      }
      ctx.beginPath()
      ctx.arc(0, r * 0.20, r * 0.06, 0, Math.PI * 2)
      ctx.fill()
      return
    }
    case 'hub': {
      // Three concentric squares
      for (const k of [0.55, 0.35, 0.15] as const) {
        ctx.beginPath()
        ctx.rect(-r * k, -r * k, r * k * 2, r * k * 2)
        ctx.stroke()
      }
      return
    }
    default: {
      // Generic dot in ring
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

export interface DeviceDrawArgs {
  ctx: CanvasRenderingContext2D
  cx: number
  cy: number
  /** Pin radius in screen px. 14 ≈ default. */
  r: number
  category: string
  /** v26 — device catalog ID for per-model glyphs (more recognizable than category alone) */
  deviceId?: string
  selected: boolean
  hovered: boolean
  /** Mode-state: on (true), off (false), or unknown (null). Drives glow. */
  on: boolean | null
  brightness: number | null
  locked: boolean | null
  armed: boolean | null
  /** Whether the active mode highlights this device (alpha modulation). */
  active: boolean
  theme: Theme
}

/**
 * Draw one device pin with category-specific glyph, drop shadow, optional
 * glow halo (when on), brightness arc, and lock/alarm pip.
 */
export function drawDevicePin(args: DeviceDrawArgs) {
  const { ctx, cx, cy, r, category, deviceId, selected, hovered, on, brightness, locked, armed, active, theme } = args
  const color = DEVICE_COLORS[category] ?? DEVICE_COLORS.other
  const alpha = active ? 1 : 0.32
  ctx.save()
  ctx.globalAlpha = alpha

  // Selection ring
  if (selected) {
    ctx.fillStyle = 'rgba(200, 182, 142,0.22)'
    ctx.beginPath()
    ctx.arc(cx, cy, r + 9, 0, Math.PI * 2)
    ctx.fill()
  }

  // Glow when on
  if (on === true) {
    const glow = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r + 14)
    glow.addColorStop(0, color + 'aa')
    glow.addColorStop(0.6, color + '33')
    glow.addColorStop(1, color + '00')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(cx, cy, r + 14, 0, Math.PI * 2)
    ctx.fill()
  }

  // Drop shadow on the body
  ctx.save()
  ctx.shadowColor = theme.shadow
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 1.5
  // Body — solid color when on, neutral surface when off/unknown
  ctx.fillStyle = on === true ? color : theme.surface
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Hover highlight ring
  if (hovered && !selected) {
    ctx.strokeStyle = theme.selectSoft
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2)
    ctx.stroke()
  }

  // Outer ring
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()

  // Glyph — per-deviceId where available, else category fallback
  ctx.save()
  ctx.translate(cx, cy)
  ctx.fillStyle = on === true ? '#ffffff' : color
  ctx.strokeStyle = on === true ? '#ffffff' : color
  drawDeviceGlyph(ctx, deviceId, category, r * 0.95, on)
  ctx.restore()

  // Off cross overlay
  if (on === false) {
    ctx.strokeStyle = 'rgba(140, 140, 150, 0.55)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(cx - r * 0.55, cy - r * 0.55)
    ctx.lineTo(cx + r * 0.55, cy + r * 0.55)
    ctx.moveTo(cx + r * 0.55, cy - r * 0.55)
    ctx.lineTo(cx - r * 0.55, cy + r * 0.55)
    ctx.stroke()
  }

  // Brightness arc (top, 12 o'clock anti-clockwise to value)
  if (brightness !== null && brightness > 0 && brightness < 100) {
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(cx, cy, r + 4, -Math.PI / 2, -Math.PI / 2 + (brightness / 100) * Math.PI * 2)
    ctx.stroke()
  }

  // Status pip (top-right): lock = green, alarm armed = red
  if (locked === true || armed === true) {
    const px = cx + r * 0.85
    const py = cy - r * 0.85
    ctx.fillStyle = armed ? '#d06464' : '#7cba7a'
    ctx.beginPath()
    ctx.arc(px, py, 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = '7px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(armed ? '!' : '✓', px, py + 0.5)
  }

  ctx.restore()
}

// ─────────────────────────────────────────────────────────────────────
// Alignment guides — used while dragging
// ─────────────────────────────────────────────────────────────────────

/** Draw a thin dashed pink line spanning the canvas at the given screen Y or X. */
export function drawAlignmentLine(
  ctx: CanvasRenderingContext2D,
  axis: 'h' | 'v',
  pos: number,
  canvasW: number,
  canvasH: number,
) {
  ctx.save()
  ctx.strokeStyle = '#e57bb1'
  ctx.lineWidth = 1
  ctx.setLineDash([5, 4])
  ctx.beginPath()
  if (axis === 'h') {
    ctx.moveTo(0, pos); ctx.lineTo(canvasW, pos)
  } else {
    ctx.moveTo(pos, 0); ctx.lineTo(pos, canvasH)
  }
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()
}
