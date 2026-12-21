/**
 * Omega Floor — the canvas editor (PERFORMANCE OPTIMIZED).
 *
 * Pure HTML5 Canvas with hand-rolled render loop via requestAnimationFrame.
 * All world coordinates are in centimeters; the viewport stores zoom (px per cm) and offset (px).
 *
 * PERFORMANCE FIX:
 * - Canvas renders via requestAnimationFrame, independent of React render cycle
 * - Mouse position stored in ref (not state) to avoid re-renders on every move
 * - Only triggers React state when actual changes happen (selection, tool change, etc.)
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePlanStore } from '@/store/usePlanStore'
import { useUIStore } from '@/store/useUIStore'
import type { Floor, Point, RemoteCursor, Tool, Wall, WallSubtype } from '@/types'
import { DEVICES } from '@/data/devices'
import { FURNITURE } from '@/data/furniture'
import { snap, clamp, dist, pointInPolygon } from '@/lib/utils'
import { play as playSound } from '@/lib/sound'
import { cinematicReact } from '@/lib/cinematic'
import { resolveFloorMaterial } from '@/lib/materials'
import { deriveRoomLighting, deriveLightSources } from '@/lib/lighting'
import { daylightWash } from '@/lib/dayCycle'
import { shadowQuad } from '@/lib/shadow2d'
import { sunPosition, sunColor, windowLightPatch, sunTimes, sunShadowPolygon } from '@/lib/sunStudy'
import { parseMeters, setWallLength, wallLengthCm } from '@/lib/wallLength'
import {
  readTheme,
  drawWall,
  drawRoomFill,
  drawRoomFloor,
  drawRoomLabel,
  drawFurnitureGlyph,
  drawDevicePin,
  drawAlignmentLine,
  roundRect,
} from '@/lib/canvasGlyphs'

const DEVICE_MAP = Object.fromEntries(DEVICES.map((d) => [d.id, d] as const))
const FURN_MAP = Object.fromEntries(FURNITURE.map((f) => [f.id, f] as const))

/** Raumfläche in m² aus dem Polygon (cm), wie QuickStats: Gaußsche Trapezformel. */
const AREA_FMT = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
function roomAreaM2(poly: { x: number; y: number }[]): number {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    a += p.x * q.y - q.x * p.y
  }
  return Math.abs(a) / 2 / 10000
}

/** Shared offscreen canvas for occluded light pools (one light at a time). */
let poolScratch: HTMLCanvasElement | null = null
function getPoolScratch(): HTMLCanvasElement {
  if (!poolScratch) poolScratch = document.createElement('canvas')
  return poolScratch
}

/** `#rrggbb` + a 0…1 alpha → an `rgba()` string (for light-pool gradients). */
function hexWithAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

export interface OmegaFloorCanvasProps {
  atelier?: boolean
  /** Atelier: Maßketten an allen Wänden zeigen (Werkzeug „Maße"). */
  dimensions?: boolean
  /** Live cursors from other users (Supabase realtime broadcast). */
  cursors?: Record<string, RemoteCursor>
  /** Throttled publisher; called on every pointermove. */
  publishCursor?: (worldX: number, worldY: number, floorId: string, tool: Tool) => void
  /**
   * Foto-Grundriss (Claude, Runde 7): Unter der Zeichenfläche liegt `underlay`
   * — die Draufsicht der Echtzeit-Engine, synchron zu Zoom und Verschiebung.
   * Die Zeichenfläche gibt dann die Hausfläche frei und zeichnet nur noch, was
   * zum Bearbeiten gehört: Auswahl, Griffe, Raumschilder, Maße, Geräte.
   */
  photo?: boolean
  underlay?: ReactNode
  /** Atelier: Anzeigeeinheit für Längen (Statusleiste, Claude Runde 8). Standard Meter. */
  unit?: 'm' | 'cm'
  /** Fotoplan: Smart-Home-Geräte als Punkte zeigen (Ebenen-Menü). Standard aus — wie im Zielbild. */
  photoDevices?: boolean
  onLibraryDrop?: (kind:string)=>void
  /** Erstes Einpassen: verdeckte Ränder (Werkzeugleiste, Raum-Leiste …) und Rand für Maßketten. */
  fitInsets?: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>
  fitPadding?: number
}

/** Drag-&-Drop-Typ der Bibliothek: `furniture:<id>` bzw. `device:<id>`. */
export const LIBRARY_DND = 'application/x-omega-katalog'

/** Zentimeter-Eingabe („345", „345 cm", „345,5") → cm; 5 cm … 100 m. */
function parseCm(input: string): number | null {
  const v = Number(input.replace(/\s*cm\s*$/i, '').replace(',', '.').trim())
  return Number.isFinite(v) && v >= 5 && v <= 10000 ? v : null
}

export function OmegaFloorCanvas({ cursors, publishCursor, atelier = false, dimensions = false, photo = false, underlay, unit = 'm', photoDevices = false, onLibraryDrop, fitInsets, fitPadding = 60 }: OmegaFloorCanvasProps = {}) {
  const devicesShown = (fl: { layers: { devices: boolean } }) => fl.layers.devices && ((!atelier && !photo) || photoDevices)
  // Längen in der gewählten Einheit (Atelier). Mit `suffix=false` nur die Zahl (Teilmaße in Ketten).
  const lenText = (cm: number, suffix = true) => unit === 'cm'
    ? `${Math.round(cm)}${suffix ? ' cm' : ''}`
    : (cm / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (suffix ? ' m' : '')
  const parseLen = (v: string) => unit === 'cm' ? parseCm(v) : parseMeters(v)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef<number | null>(null)

  const doc = usePlanStore((s) => s.doc)
  const floor = useMemo<Floor | undefined>(
    () => doc?.floors.find((f) => f.id === doc.activeFloorId),
    [doc],
  )
  const tool = usePlanStore((s) => s.tool)
  const selection = usePlanStore((s) => s.selection)
  const viewport = usePlanStore((s) => s.viewport)
  const hoverDevice = usePlanStore((s) => s.hoverDeviceCatalogId)
  const hoverFurn = usePlanStore((s) => s.hoverFurnitureCatalogId)

  const setViewport = usePlanStore((s) => s.setViewport)
  const fitToView = usePlanStore((s) => s.fitToView)
  const setSelection = usePlanStore((s) => s.setSelection)
  const addDevice = usePlanStore((s) => s.addDevice)
  const addFurniture = usePlanStore((s) => s.addFurniture)
  const addWall = usePlanStore((s) => s.addWall)
  const addRoom = usePlanStore((s) => s.addRoom)
  const addRectRoom = usePlanStore((s) => s.addRectRoom)
  const addLabel = usePlanStore((s) => s.addLabel)
  const moveSelection = usePlanStore((s) => s.moveSelection)
  const setTool = usePlanStore((s) => s.setTool)
  const rotateSelection = usePlanStore((s) => s.rotateSelection)
  const deleteSelection = usePlanStore((s) => s.deleteSelection)
  const resizeFurniture = usePlanStore((s) => s.resizeFurniture)
  const updateDoc = usePlanStore((s) => s.updateDoc)
  // Atelier — Wandlänge direkt am Plan bearbeiten (statt Dialog mit Dropdown).
  const [editWall, setEditWall] = useState<string | null>(null)
  const [editVal, setEditVal] = useState('')
  const [editErr, setEditErr] = useState(false)

  const pushToast = useUIStore((s) => s.pushToast)
  // Living-Home day cycle: null = off (normal view), else the current hour.
  const timeOfDay = useUIStore((s) => s.timeOfDay)
  const timeRef = useRef(timeOfDay)
  timeRef.current = timeOfDay

  const [size, setSize] = useState({ w: 0, h: 0 })
  const [wallStart, setWallStart] = useState<Point | null>(null)
  // v26 — terrace drag-rectangle: first corner
  const [terraceStart, setTerraceStart] = useState<Point | null>(null)
  const [measureStart, setMeasureStart] = useState<Point | null>(null)
  const [labelDraft, setLabelDraft] = useState<{ world: Point; x: number; y: number; text: string } | null>(null)
  const [measureEnd, setMeasureEnd] = useState<Point | null>(null)
  const mouseRef = useRef<Point | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const dragLast = useRef<{ x: number; y: number } | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const spaceDown = useRef(false)
  const chain = useRef<Point[]>([])
  useEffect(()=>{
    // A half-finished shape belongs to exactly one tool on one floor.
    chain.current=[]
    setWallStart(null)
    setTerraceStart(null)
    setMeasureStart(null)
    setMeasureEnd(null)
  },[tool,floor?.id])
  const underlayImage = useRef<HTMLImageElement | null>(null)
  useEffect(() => {
    underlayImage.current = null
    if (!doc?.underlay || !/^data:image\/(png|jpeg|webp);base64,/.test(doc.underlay.image)) return
    const img = new Image()
    img.onload = () => { underlayImage.current = img; needsRedraw.current = true }
    img.src = doc.underlay.image
    return () => { img.onload = null }
  }, [doc?.underlay?.image])
  const needsRedraw = useRef(true)
  const viewportRef = useRef(viewport)
  viewportRef.current = viewport
  // ───── DRAG OFFSET — purely local during drag ─────
  // Holds the in-progress (un-committed) world-space delta for the dragged
  // item(s). Stored in a ref so we DON'T re-render React on every pointer
  // move; the canvas redraw loop reads it directly. On pointer-up we commit
  // ONE moveSelection() call to the store (= one history entry, one persist).
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  // Same idea for live rotation
  const [isRotating, setIsRotating] = useState(false)
  const rotationStartAngleRef = useRef(0)   // angle from item-center to mouse at rotation start
  const rotationOffsetRef = useRef(0)        // current accumulated delta in deg

  // Live-resize state for furniture corners/edges. 8 handles total: nw,n,ne,e,se,s,sw,w.
  // While resizing we track the original size + position and a delta in world coords.
  type ResizeAnchor = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
  const [isResizing, setIsResizing] = useState(false)
  // v22 — right-click context menu
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; type: 'device' | 'furniture' | 'wall'; id: string } | null>(null)
  const resizeAnchorRef = useRef<ResizeAnchor | null>(null)
  const resizeOriginalRef = useRef<{ w: number; h: number; cx: number; cy: number; rot: number } | null>(null)
  const resizeStartWorldRef = useRef<Point | null>(null)
  // Live new dimensions (relative to the original frame; renderer reads these refs)
  const resizeLiveRef = useRef<{ w: number; h: number; dx: number; dy: number }>({ w: 0, h: 0, dx: 0, dy: 0 })

  // Mobile gesture refs
  const touchStartDist = useRef(0)
  const touchStartZoom = useRef(0)
  const touchMidpoint = useRef<Point | null>(null)
  const isPinching = useRef(false)

  // ───── Resize observer ─────
  useEffect(() => {
    if (!wrapRef.current) return
    const el = wrapRef.current
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect()
      setSize({ w: rect.width, h: rect.height })
      needsRedraw.current = true
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ───── Coordinate transforms ─────
  const screenToWorld = useCallback(
    (sx: number, sy: number): Point => ({
      x: (sx - viewportRef.current.offsetX) / viewportRef.current.zoom,
      y: (sy - viewportRef.current.offsetY) / viewportRef.current.zoom,
    }),
    [],
  )
  const worldToScreen = useCallback(
    (p: Point) => ({
      x: p.x * viewportRef.current.zoom + viewportRef.current.offsetX,
      y: p.y * viewportRef.current.zoom + viewportRef.current.offsetY,
    }),
    [],
  )

  const snapWorld = useCallback(
    (p: Point): Point => {
      if (!doc?.settings.snap) return p
      const s = doc.settings.snapStep
      return { x: snap(p.x, s), y: snap(p.y, s) }
    },
    [doc],
  )

  /**
   * v18 — snap a world point to the nearest wall if it's within 30 cm.
   * Projects onto the wall segment and pulls the point flush against the wall.
   * Used during device placement so smart-home gear naturally aligns.
   */
  const SNAP_TO_WALL_CM = 30
  const snapToWall = useCallback(
    (p: Point): Point => {
      if (!floor || doc?.settings.magnet === false) return p
      let best: { dist: number; pt: Point } | null = null
      for (const w of floor.walls) {
        const dx = w.b.x - w.a.x
        const dy = w.b.y - w.a.y
        const len2 = dx * dx + dy * dy
        if (len2 === 0) continue
        const t = Math.max(0, Math.min(1, ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / len2))
        const px = w.a.x + t * dx
        const py = w.a.y + t * dy
        const d = Math.hypot(px - p.x, py - p.y)
        if (d < SNAP_TO_WALL_CM && (best === null || d < best.dist)) {
          best = { dist: d, pt: { x: px, y: py } }
        }
      }
      return best ? best.pt : p
    },
    [floor, doc?.settings.magnet],
  )

  // ───── Hit testing ─────
  /** Returns the world-space center of the single selected device/furniture, or null. */
  const selectedSingleCenter = useCallback((): { pos: Point; rot: number } | null => {
    if (!floor) return null
    if (selection.ids.length !== 1) return null
    if (selection.type === 'device') {
      const d = floor.devices.find((x) => x.id === selection.ids[0])
      if (d) return { pos: d.position, rot: d.rotation ?? 0 }
    }
    if (selection.type === 'furniture') {
      const f = floor.furniture.find((x) => x.id === selection.ids[0])
      if (f && !f.locked) {
        return { pos: f.position, rot: f.rotation ?? 0 }
      }
    }
    return null
  }, [floor, selection])

  /** Screen-space position of the rotation handle for the currently selected single item.
   *  The handle sits ~30 px above the item center. */
  const rotationHandleScreen = useCallback((): { x: number; y: number } | null => {
    const sc = selectedSingleCenter()
    if (!sc) return null
    // Apply live drag offset
    const cx = sc.pos.x + (isDragging ? dragOffsetRef.current.x : 0)
    const cy = sc.pos.y + (isDragging ? dragOffsetRef.current.y : 0)
    // Handle direction: world -Y in the item's rotated frame; we just place it above center on screen
    const screenC = (() => {
      const z = viewportRef.current.zoom
      return {
        x: cx * z + viewportRef.current.offsetX,
        y: cy * z + viewportRef.current.offsetY,
      }
    })()
    return { x: screenC.x, y: screenC.y - 36 }
  }, [selectedSingleCenter, isDragging])

  /** Returns screen-space positions of all 8 resize handles for the
   *  currently selected single furniture item, or null. */
  const resizeHandlesScreen = useCallback((): null | Array<{ anchor: 'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'; x: number; y: number }> => {
    if (!floor) return null
    if (selection.type !== 'furniture' || selection.ids.length !== 1) return null
    const f = floor.furniture.find((x) => x.id === selection.ids[0])
    if (!f || f.locked) return null
    const entry = FURN_MAP[f.furnitureId]
    let [w, h] = f.size ?? entry?.size ?? [60, 60]
    // While resizing, draw handles at the LIVE size + offset
    let cx = f.position.x
    let cy = f.position.y
    if (isResizing && resizeLiveRef.current.w) {
      w = resizeLiveRef.current.w
      h = resizeLiveRef.current.h
      cx += resizeLiveRef.current.dx
      cy += resizeLiveRef.current.dy
    }
    if (isDragging) {
      cx += dragOffsetRef.current.x
      cy += dragOffsetRef.current.y
    }
    const rot = ((f.rotation ?? 0) + (isRotating ? rotationOffsetRef.current : 0)) * Math.PI / 180
    const cos = Math.cos(rot), sin = Math.sin(rot)
    const z = viewportRef.current.zoom
    const ox = viewportRef.current.offsetX
    const oy = viewportRef.current.offsetY
    // 8 handle positions in the item's local frame (cm)
    const hx = w / 2, hy = h / 2
    const local: Array<['nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w', number, number]> = [
      ['nw', -hx, -hy], ['n', 0, -hy], ['ne', hx, -hy],
      ['e',  hx,   0],
      ['se', hx,  hy], ['s', 0,  hy], ['sw', -hx, hy],
      ['w', -hx,   0],
    ]
    return local.map(([anchor, lx, ly]) => {
      const wx = cx + lx * cos - ly * sin
      const wy = cy + lx * sin + ly * cos
      return { anchor, x: wx * z + ox, y: wy * z + oy }
    })
  }, [floor, selection, isResizing, isDragging, isRotating])

  const hitTest = useCallback(
    (world: Point): { type: 'device' | 'furniture' | 'label' | 'room'; id: string } | null => {
      if (!floor) return null
      if (devicesShown(floor)) for (let i = floor.devices.length - 1; i >= 0; i--) {
        const d = floor.devices[i]
        if (dist(world, d.position) < 22) return { type: 'device', id: d.id }
      }
      if (floor.layers.furniture) for (let i = floor.furniture.length - 1; i >= 0; i--) {
        const f = floor.furniture[i]
        if (f.hidden) continue
        const entry = FURN_MAP[f.furnitureId]
        const [w, h] = f.size ?? entry?.size ?? [60, 60]
        const dx = world.x - f.position.x
        const dy = world.y - f.position.y
        const a = (f.rotation ?? 0)*Math.PI/180
        if (Math.abs(dx*Math.cos(a)+dy*Math.sin(a)) <= w / 2 &&
            Math.abs(dy*Math.cos(a)-dx*Math.sin(a)) <= h / 2) return { type: 'furniture', id: f.id }
      }
      if (floor.layers.labels) for (let i = floor.labels.length - 1; i >= 0; i--) {
        const l = floor.labels[i]
        if (atelier && floor.rooms.some(r=>r.name===l.text && pointInPolygon(l.position,r.polygon))) continue
        if (dist(world, l.position) < 50) return { type: 'label', id: l.id }
      }
      // Rooms — lowest priority (so devices/furniture on top win). Point-in-polygon.
      for (let i = floor.rooms.length - 1; i >= 0; i--) {
        const room = floor.rooms[i]
        if (room.polygon.length >= 3 && pointInPolygon(world, room.polygon)) {
          return { type: 'room', id: room.id }
        }
      }
      return null
    },
    [floor, photo, photoDevices, atelier], // eslint-disable-line react-hooks/exhaustive-deps
  )

  // ───── requestAnimationFrame Render loop ─────
  useEffect(() => {
    if (!canvasRef.current) return
    const cvs = canvasRef.current
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const ctx = cvs.getContext('2d')
    if (!ctx) return

    function frame() {
      if (!needsRedraw.current) {
        rafRef.current = requestAnimationFrame(frame)
        return
      }
      needsRedraw.current = false

      cvs.width = Math.round(size.w * dpr)
      cvs.height = Math.round(size.h * dpr)
      cvs.style.width = `${size.w}px`
      cvs.style.height = `${size.h}px`
      if (!ctx) {
        rafRef.current = requestAnimationFrame(frame)
        return
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      if (!doc || !floor) {
        rafRef.current = requestAnimationFrame(frame)
        return
      }

      draw(ctx, size.w, size.h)
      rafRef.current = requestAnimationFrame(frame)
    }

    function draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
      if (!doc || !floor) return

      // Theme — read CSS vars once per frame (cheap, lets dark mode work)
      const theme = readTheme(atelier ? cvs : undefined)

      // Background
      ctx.fillStyle = theme.paper
      // Use --bg from root for the canvas background outside the paper
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0A0A0B'
      if(photo && atelier){
        const paper=ctx.createRadialGradient(w*.49,h*.46,0,w*.5,h*.5,Math.hypot(w,h)*.59)
        paper.addColorStop(0,'#2c3c42')
        paper.addColorStop(1,'#101a20')
        ctx.fillStyle=paper
      }else ctx.fillStyle = photo ? '#0f0f10' : atelier ? "#f6f3eb" : bg
      ctx.fillRect(0, 0, w, h)

      // Paper — soft drop-shadow + linen tint
      const paperTL = worldToScreen({ x: 0, y: 0 })
      const paperBR = worldToScreen({ x: floor.extent.width, y: floor.extent.height })
      const pw = paperBR.x - paperTL.x
      const ph = paperBR.y - paperTL.y
      if (photo) {
        // Dunkle Arbeitsfläche mit 1-m-Raster (wie im Zielbild), dann das Fenster
        // auf die Draufsicht: Hausfläche plus Außenwand-Überstand (16 cm).
        const { zoom: z0, offsetX: ox0, offsetY: oy0 } = viewportRef.current
        // Raster nach Einstellung (Werkzeugleiste „Raster", Statusleiste „Raster 0,10 m"): fein im
        // gewählten Schritt, kräftiger je Meter.
        const grid: Array<[number, string]> = !doc.settings.showGrid ? [] : [
          ...(doc.settings.gridSize < 100 ? [[doc.settings.gridSize, 'rgba(255,255,255,0.028)'] as [number, string]] : []),
          [100, 'rgba(255,255,255,0.05)'],
        ]
        for (const [cm, col] of grid) {
          const step = cm * z0
          if (step < (cm >= 100 ? 12 : 9)) continue
          ctx.strokeStyle = col
          ctx.lineWidth = 1
          ctx.beginPath()
          for (let x = ((ox0 % step) + step) % step; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h) }
          for (let y = ((oy0 % step) + step) % step; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y) }
          ctx.stroke()
        }
        const m = 16 * viewportRef.current.zoom
        ctx.clearRect(paperTL.x - m, paperTL.y - m, pw + 2 * m, ph + 2 * m)
      } else if (atelier) {
        const {zoom,offsetX,offsetY}=viewportRef.current
        if(doc.settings.showGrid) {
          for(const [cm,color] of [[doc.settings.gridSize,'#ebe6dd'],[100,'#ddd7cc']] as const){
            if (cm===100 && color==='#ebe6dd') continue
            const step=cm*zoom
            if(step<12) continue
            ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath()
            for(let x=offsetX%step;x<w;x+=step){ctx.moveTo(x,0);ctx.lineTo(x,h)}
            for(let y=offsetY%step;y<h;y+=step){ctx.moveTo(0,y);ctx.lineTo(w,y)}
            ctx.stroke()
          }
        }
        if(underlayImage.current && doc.underlay?.floorId===floor.id){
          ctx.save();ctx.globalAlpha=.48
          ctx.drawImage(underlayImage.current,paperTL.x,paperTL.y,doc.underlay.widthCm*zoom,doc.underlay.heightCm*zoom)
          ctx.restore()
        }
      } else {
      ctx.save()
      ctx.shadowColor = theme.paperShadow
      ctx.shadowBlur = 24
      ctx.shadowOffsetY = 6
      ctx.fillStyle = theme.paper
      ctx.fillRect(paperTL.x, paperTL.y, pw, ph)
      ctx.restore()
      // Vignette tint inside the paper (very subtle)
      const tint = ctx.createLinearGradient(paperTL.x, paperTL.y, paperBR.x, paperBR.y)
      tint.addColorStop(0, 'rgba(199, 162, 78, 0.03)')
      tint.addColorStop(1, 'rgba(199, 162, 78, 0.07)')
      ctx.fillStyle = tint
      ctx.fillRect(paperTL.x, paperTL.y, pw, ph)

      // Grid — major (gridSize) + minor (gridSize / 5), fade out at low zoom
      if (doc.settings.showGrid) {
        const z = viewportRef.current.zoom
        const major = doc.settings.gridSize
        const minor = Math.max(major / 5, 5)

        // Premium dot grid — only when zoomed in enough to read
        // (line grid felt too technical; dots feel like high-end design tools)
        if (z > 0.20) {
          const dotSpacing = z > 0.50 ? minor : major
          const dotSize = z > 0.80 ? 1.4 : 1.0
          ctx.fillStyle = theme.gridMajor
          // Confine dots to the paper rect so we don't paint into the margin
          for (let x = 0; x <= floor.extent.width; x += dotSpacing) {
            for (let y = 0; y <= floor.extent.height; y += dotSpacing) {
              const p = worldToScreen({ x, y })
              ctx.beginPath()
              ctx.arc(p.x, p.y, dotSize, 0, Math.PI * 2)
              ctx.fill()
            }
          }
          // Major-grid emphasis: slightly larger, more opaque dots at major intervals
          if (z > 0.40 && dotSpacing < major) {
            ctx.fillStyle = theme.gridMajor.replace('0.4', '0.7') // approximation
            for (let x = 0; x <= floor.extent.width; x += major) {
              for (let y = 0; y <= floor.extent.height; y += major) {
                const p = worldToScreen({ x, y })
                ctx.beginPath()
                ctx.arc(p.x, p.y, dotSize * 1.5, 0, Math.PI * 2)
                ctx.fill()
              }
            }
          }
        }
      }

      // Paper edge — thin accent rule
      ctx.strokeStyle = theme.paperEdge
      ctx.lineWidth = 1
      ctx.strokeRect(paperTL.x, paperTL.y, pw, ph)

      }

      // Rooms — indoor floors render their catalog material + ambient light;
      // outdoor zones keep the decking treatment.
      const activeMode = doc.activeModeKey
      for (const room of photo ? [] : floor.rooms) {
        const screenPts = room.polygon.map((p) => worldToScreen(p))
        if ((room.zoneType ?? 'indoor') === 'outdoor') {
          drawRoomFill(ctx, screenPts, theme, 'outdoor')
        } else {
          const material = resolveFloorMaterial(room)
          const lighting = deriveRoomLighting({
            roomId: room.id,
            devices: floor.devices,
            lookup: (id) => DEVICE_MAP[id]?.category,
            mode: activeMode,
          })
          drawRoomFloor(ctx, screenPts, material, lighting, atelier ? viewportRef.current.zoom : undefined)
        }
      }

      // ── Living-Home daylight wash ──────────────────────────────────────
      // When the day cycle is running, wash the floor with the time of day:
      // night multiplies a deep cool blue (so lamp pools glow), day screens a
      // soft daylight, dawn/dusk warm it. Applied to the floor only — walls,
      // furniture and labels stay full-strength and legible on top.
      const tod = timeRef.current
      const nightF = tod !== null ? daylightWash(tod).night : 0
      if (tod !== null && !photo) {
        const wash = daylightWash(tod)
        ctx.save()
        if (wash.night > 0.01) {
          ctx.globalCompositeOperation = 'multiply'
          ctx.fillStyle = hexWithAlpha('#0b1626', 0.66 * wash.night)
          ctx.fillRect(paperTL.x, paperTL.y, pw, ph)
        }
        if (wash.day > 0.01) {
          ctx.globalCompositeOperation = 'screen'
          ctx.fillStyle = hexWithAlpha('#fff3da', 0.20 * wash.day)
          ctx.fillRect(paperTL.x, paperTL.y, pw, ph)
        }
        if (wash.dusk > 0.01) {
          ctx.globalCompositeOperation = 'screen'
          ctx.fillStyle = hexWithAlpha('#e0873a', 0.14 * wash.dusk)
          ctx.fillRect(paperTL.x, paperTL.y, pw, ph)
        }
        ctx.restore()
      }

      // ── Sonnenstudie — real sun through the windows ────────────────────
      // Genuine solar geometry (declination + hour angle for today's date at
      // 51°N, north = up): every window projects its patch of sunlight onto
      // the floor — starting past the sill's shadow, lengthening and warming
      // as the sun sinks. Runs on the day-cycle clock when it's active, on
      // the real current time otherwise, so the plan always carries the sun
      // your flat has right now.
      //
      // Atelier (Claude, 22.11.): der Vollbild-Plan ist eine ruhige technische
      // Zeichnung. Lange Wintersonnen-Schatten der Möbel liefen hier als breite
      // graue Diagonalen über den ganzen Grundriss (auch außerhalb der Räume).
      // Die Sonnenstudie bleibt in den erweiterten Werkzeugen erhalten.
      if (!atelier) {
        const nowDate = new Date()
        const dayOfYear = Math.floor((nowDate.getTime() - new Date(nowDate.getFullYear(), 0, 0).getTime()) / 86400000)
        const sunHour = tod ?? nowDate.getHours() + nowDate.getMinutes() / 60
        const sun = sunPosition(dayOfYear, sunHour)
        if (sun.altitude > 2) {
          const indoorRooms = floor.rooms.filter((r) => (r.zoneType ?? 'indoor') === 'indoor' && r.polygon.length >= 3)
          const hex = sunColor(sun.altitude)

          // Collect valid window patches once — drawn now, dusted later.
          const patches: Array<{ quad: [Point, Point, Point, Point]; seed: number }> = []
          floor.walls.forEach((w, wi) => {
            if ((w.subtype ?? 'wall') !== 'window') return
            const patch = windowLightPatch(w, sun)
            if (!patch) return
            if (!indoorRooms.some((r) => pointInPolygon(patch.probe, r.polygon))) return
            patches.push({ quad: patch.quad, seed: wi * 37.7 })
          })

          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          for (const { quad } of patches) {
            const [a, b, c2, d2] = quad.map((p) => worldToScreen(p))
            // Brightest at the window edge, fading with reach.
            const grad = ctx.createLinearGradient(
              (a.x + b.x) / 2, (a.y + b.y) / 2,
              (c2.x + d2.x) / 2, (c2.y + d2.y) / 2,
            )
            const alpha = 0.34 * Math.min(1, sun.intensity + 0.25)
            grad.addColorStop(0, hexWithAlpha(hex, alpha))
            grad.addColorStop(1, hexWithAlpha(hex, 0))
            ctx.fillStyle = grad
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.lineTo(c2.x, c2.y)
            ctx.lineTo(d2.x, d2.y)
            ctx.closePath()
            ctx.fill()
          }
          ctx.restore()

          // Furniture throws real sun shadows — long in the evening, tucked
          // in at noon — multiplied over the floor (they cut visibly through
          // the window patches, exactly like a sofa blocking the light).
          if (floor.layers.furniture) {
            ctx.save()
            ctx.globalCompositeOperation = 'multiply'
            ctx.fillStyle = hexWithAlpha('#0d1420', 0.16 * Math.min(1, sun.intensity + 0.3))
            for (const f of floor.furniture) {
              if (f.hidden) continue
              const entry = FURN_MAP[f.furnitureId]
              const [fw, fh] = f.size ?? entry?.size ?? [60, 60]
              const rot = ((f.rotation ?? 0) * Math.PI) / 180
              const cosR = Math.cos(rot)
              const sinR = Math.sin(rot)
              const corners: Point[] = [
                { x: -fw / 2, y: -fh / 2 }, { x: fw / 2, y: -fh / 2 },
                { x: fw / 2, y: fh / 2 }, { x: -fw / 2, y: fh / 2 },
              ].map((p) => ({
                x: f.position.x + p.x * cosR - p.y * sinR,
                y: f.position.y + p.x * sinR + p.y * cosR,
              }))
              const shadow = sunShadowPolygon(corners, sun, 75)
              if (!shadow) continue
              ctx.beginPath()
              shadow.forEach((p, i) => {
                const s = worldToScreen(p)
                if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y)
              })
              ctx.closePath()
              ctx.fill()
            }
            ctx.restore()
          }

          // Dust motes drifting in the beams — the atelier moment. Seeded
          // per window (stable), phased by the day-cycle clock so they float
          // while the Tagesverlauf plays.
          {
            const fract = (x: number) => x - Math.floor(x)
            ctx.save()
            ctx.globalCompositeOperation = 'lighter'
            for (const { quad, seed } of patches) {
              const [q0, q1, q2, q3] = quad
              for (let i = 0; i < 12; i++) {
                const u0 = fract(Math.sin(i * 127.1 + seed) * 43758.5453)
                const v0 = fract(Math.sin(i * 311.7 + seed * 1.7) * 12543.21)
                const u = Math.min(1, Math.max(0, u0 + 0.04 * Math.sin(sunHour * 2.1 + i)))
                const v = fract(v0 + sunHour * 0.05 + i * 0.013)
                // Bilinear point in the patch: near edge q0→q1, far edge q3→q2.
                const nx = q0.x + (q1.x - q0.x) * u
                const ny = q0.y + (q1.y - q0.y) * u
                const fx = q3.x + (q2.x - q3.x) * u
                const fy = q3.y + (q2.y - q3.y) * u
                const s = worldToScreen({ x: nx + (fx - nx) * v, y: ny + (fy - ny) * v })
                ctx.globalAlpha = 0.10 + 0.16 * fract(u0 * 7.3 + i)
                ctx.fillStyle = '#fff4dc'
                ctx.beginPath()
                ctx.arc(s.x, s.y, 1.1, 0, Math.PI * 2)
                ctx.fill()
              }
            }
            ctx.restore()
          }
        }

        // Architect's sun-path diagram — only while the day cycle plays: a
        // fine ring around the paper, the day's arc, and the sun disc riding
        // its true azimuth. Quiet, like a drawing-margin annotation.
        if (tod !== null) {
          const cxp = paperTL.x + pw / 2
          const cyp = paperTL.y + ph / 2
          const ringR = Math.hypot(pw, ph) / 2 + 30
          const times = sunTimes(dayOfYear)
          const azToAngle = (az: number) => (az - 90) * (Math.PI / 180) // north=up → canvas angle
          ctx.save()
          ctx.strokeStyle = 'rgba(199,162,78,0.14)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(cxp, cyp, ringR, 0, Math.PI * 2)
          ctx.stroke()
          // Day arc: from sunrise azimuth to sunset azimuth (through south).
          const azRise = sunPosition(dayOfYear, times.sunrise + 0.1).azimuth
          const azSet = sunPosition(dayOfYear, times.sunset - 0.1).azimuth
          ctx.strokeStyle = 'rgba(230,204,134,0.4)'
          ctx.lineWidth = 1.6
          ctx.beginPath()
          ctx.arc(cxp, cyp, ringR, azToAngle(azRise), azToAngle(azSet))
          ctx.stroke()
          if (sun.altitude > 0) {
            const ang = azToAngle(sun.azimuth)
            const sx2 = cxp + Math.cos(ang) * ringR
            const sy2 = cyp + Math.sin(ang) * ringR
            const discR = 4 + 3 * Math.min(1, sun.altitude / 60)
            const glow = ctx.createRadialGradient(sx2, sy2, 0, sx2, sy2, discR * 3.2)
            glow.addColorStop(0, 'rgba(255,224,150,0.85)')
            glow.addColorStop(0.5, 'rgba(230,180,90,0.25)')
            glow.addColorStop(1, 'rgba(230,180,90,0)')
            ctx.fillStyle = glow
            ctx.beginPath()
            ctx.arc(sx2, sy2, discR * 3.2, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = '#FFE7AE'
            ctx.beginPath()
            ctx.arc(sx2, sy2, discR, 0, Math.PI * 2)
            ctx.fill()
          }
          ctx.restore()
        }
      }

      // ── Light pools ────────────────────────────────────────────────────
      // Every luminaire that is on for the active mode casts a soft pool of its
      // own colour onto the floor, additively blended so overlapping lights
      // brighten. Reuses the same per-light model the 3D point lights consume,
      // so switching an OMEGA mode re-lights the whole plan. Drawn under the
      // walls/furniture (which then occlude it) and under the pins/labels; at
      // night the pools burn a little brighter so lamps punch through the dark.
      if (devicesShown(floor) && !photo) {
        const sources = deriveLightSources({
          devices: floor.devices,
          lookup: (id) => DEVICE_MAP[id]?.category,
          mode: activeMode,
        })
        const zoom = viewportRef.current.zoom
        const boost = 1 + 0.7 * nightF
        // Each pool renders into an offscreen scratch first so the walls'
        // shadow quads can be erased out of it (destination-out) — light stops
        // at solid walls and spills through door/window openings, which is
        // what sells the plan as *lit* rather than decorated. The scratch is
        // capped in resolution (soft light survives upscaling).
        const scratch = getPoolScratch()
        const sctx = scratch.getContext('2d')
        ctx.save()
        ctx.globalCompositeOperation = atelier ? 'source-over' : 'lighter'
        if(atelier)ctx.globalAlpha=.35
        for (const s of sources) {
          if (!s.on || s.intensity <= 0) continue
          const c = worldToScreen(s.position)
          const radius = (135 + 175 * s.intensity) * zoom // cm → px, grows with brightness
          const peak = Math.min(0.85, (0.10 + 0.26 * s.intensity) * boost)
          if (radius < 3 || !sctx) continue
          const sf = Math.min(1, 520 / radius)
          const R = radius * sf
          const size = Math.ceil(R * 2)
          scratch.width = size
          scratch.height = size
          const g = sctx.createRadialGradient(R, R, R * 0.12, R, R, R)
          g.addColorStop(0, hexWithAlpha(s.color, peak))
          g.addColorStop(0.55, hexWithAlpha(s.color, peak * 0.42))
          g.addColorStop(1, hexWithAlpha(s.color, 0))
          sctx.fillStyle = g
          sctx.fillRect(0, 0, size, size)
          // Erase what the walls occlude. A hint of bleed (alpha < 1) keeps a
          // soft bounce-light feel instead of razor CAD edges.
          sctx.globalCompositeOperation = 'destination-out'
          sctx.fillStyle = 'rgba(0,0,0,0.9)'
          for (const w of floor.walls) {
            if ((w.subtype ?? 'wall') !== 'wall') continue // doors/windows leak light
            const a = worldToScreen(w.a)
            const b = worldToScreen(w.b)
            const quad = shadowQuad(c, a, b, radius, radius * 2.2)
            if (!quad) continue
            sctx.beginPath()
            sctx.moveTo((quad[0].x - (c.x - radius)) * sf, (quad[0].y - (c.y - radius)) * sf)
            for (let qi = 1; qi < 4; qi++) {
              sctx.lineTo((quad[qi].x - (c.x - radius)) * sf, (quad[qi].y - (c.y - radius)) * sf)
            }
            sctx.closePath()
            sctx.fill()
          }
          sctx.globalCompositeOperation = 'source-over'
          ctx.drawImage(scratch, c.x - radius, c.y - radius, radius * 2, radius * 2)
        }
        ctx.restore()
      }

      // Walls
      if (floor.layers.walls) {
        for (const wall of floor.walls) {
          const a = worldToScreen(wall.a)
          const b = worldToScreen(wall.b)
          const sel = selection.type === 'wall' && selection.ids.includes(wall.id)
          if (photo && !sel) continue
          const t = Math.max(2, wall.thickness * viewportRef.current.zoom * 0.6)
          const wallLen = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) || 1
          const opFrac = wall.openingWidth ? Math.min(0.7, wall.openingWidth / wallLen) : 0
          drawWall(ctx, a.x, a.y, b.x, b.y, t, sel, theme, wall.subtype ?? 'wall', opFrac)
        }
        // Selected wall: dimension callout (Atelier: editierbarer DOM-Chip, s. u.)
        if (!atelier && selection.type === 'wall' && selection.ids.length === 1) {
          const w0 = floor.walls.find((x) => x.id === selection.ids[0])
          if (w0) {
            const a = worldToScreen(w0.a)
            const b = worldToScreen(w0.b)
            const len = Math.hypot(w0.a.x - w0.b.x, w0.a.y - w0.b.y)
            const mx = (a.x + b.x) / 2
            const my = (a.y + b.y) / 2
            const dx = b.x - a.x, dy = b.y - a.y
            const L = Math.hypot(dx, dy) || 1
            const nx = -dy / L, ny = dx / L
            const offX = mx + nx * 18
            const offY = my + ny * 18
            const text = atelier ? lenText(len) : `${Math.round(len)} cm`
            ctx.save()
            ctx.font = '500 11px JetBrains Mono, monospace'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            const tw = ctx.measureText(text).width + 14
            ctx.shadowColor = theme.shadow
            ctx.shadowBlur = 6
            ctx.shadowOffsetY = 1
            ctx.fillStyle = theme.surface
            roundRect(ctx, offX - tw / 2, offY - 9, tw, 18, 9)
            ctx.fill()
            ctx.shadowBlur = 0
            ctx.strokeStyle = theme.selectSoft
            ctx.lineWidth = 1
            roundRect(ctx, offX - tw / 2, offY - 9, tw, 18, 9)
            ctx.stroke()
            ctx.fillStyle = theme.fg
            ctx.fillText(text, offX, offY)
            ctx.restore()
          }
        }
      }

      // Furniture
      if (floor.layers.furniture) {
        for (const f of floor.furniture) {
          if (f.hidden) continue
          const entry = FURN_MAP[f.furnitureId]
          let [fw, fh] = f.size ?? entry?.size ?? [60, 60]
          const sel = selection.type === 'furniture' && selection.ids.includes(f.id)
          const hov = hoverFurn === f.id
          // Apply live drag offset only to currently dragged selected items
          let livePos = f.position
          if (sel && isDragging) {
            livePos = { x: f.position.x + dragOffsetRef.current.x, y: f.position.y + dragOffsetRef.current.y }
          }
          // Apply live resize for the currently resizing item
          if (sel && isResizing && resizeLiveRef.current.w > 0) {
            fw = resizeLiveRef.current.w
            fh = resizeLiveRef.current.h
            livePos = { x: livePos.x + resizeLiveRef.current.dx, y: livePos.y + resizeLiveRef.current.dy }
          }
          const c = worldToScreen(livePos)
          const sw = fw * viewportRef.current.zoom
          const sh = fh * viewportRef.current.zoom
          ctx.save()
          ctx.translate(c.x, c.y)
          const liveRot = ((f.rotation ?? 0) + (sel && isRotating ? rotationOffsetRef.current : 0)) * Math.PI / 180
          ctx.rotate(liveRot)
          if (photo) {
            // Das Möbel selbst zeigt die Draufsicht; hier nur Auswahl und Hover.
            if (sel || hov) {
              ctx.strokeStyle = sel ? theme.select : 'rgba(255,255,255,0.8)'
              ctx.lineWidth = sel ? 2 : 1.5
              ctx.setLineDash(sel ? [] : [5, 4])
              roundRect(ctx, -sw / 2, -sh / 2, sw, sh, Math.min(6, Math.min(sw, sh) / 4))
              ctx.stroke()
              ctx.setLineDash([])
            }
            ctx.restore()
            continue
          }
          drawFurnitureGlyph(ctx, f.furnitureId, sw, sh, sel, hov, theme, viewportRef.current.zoom)
          // Atelier: Beschriftung nur, wenn sie ins Möbel passt — und immer
          // aufrecht. Vorher liefen „Esszimmerstuhl"-Texte über die Stühle
          // hinaus und standen bei gedrehten Stühlen auf dem Kopf.
          if (atelier) {
            const text = f.label || entry?.name || ''
            ctx.font = '500 10px Inter, sans-serif'
            const fitsAlong = Math.max(sw, sh) - 10
            if (text && (sel || hov || viewportRef.current.zoom > 1.1) && Math.min(sw, sh) > 18 && ctx.measureText(text).width <= fitsAlong) {
              // Lesrichtung: entlang der längeren Kante, nie kopfüber.
              let a = liveRot + (sh > sw ? Math.PI / 2 : 0)
              a = Math.atan2(Math.sin(a), Math.cos(a))
              if (a > Math.PI / 2 || a < -Math.PI / 2) a += Math.PI
              ctx.rotate(a - liveRot)
              ctx.fillStyle = theme.muted
              ctx.textAlign = 'center'
              ctx.textBaseline = 'middle'
              ctx.fillText(text, 0, 0)
            }
          } else
          // Label inside furniture if zoomed enough
          if (viewportRef.current.zoom > 0.35 && Math.min(sw, sh) > 32) {
            ctx.fillStyle = theme.muted
            ctx.font = '500 10px Inter, sans-serif'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(f.label || entry?.name || 'Möbel', 0, 0)
          }
          ctx.restore()
        }
      }

      // Image-Blaster assets — read-only markers on the furniture layer.
      // Wall art draws as a slim accent bar along its wall, floor objects as a
      // footprint; placement/management happens in the 3D studio, not here.
      if (floor.layers.furniture) {
        for (const a of floor.blasterAssets ?? []) {
          if (a.hidden) continue
          const c = worldToScreen(a.position)
          const z = viewportRef.current.zoom
          const bw = a.width * z
          const bh = (a.mount === 'wall' ? 10 : 26) * z
          ctx.save()
          ctx.translate(c.x, c.y)
          // Plan normal is (sin θ, cos θ); the marker bar runs perpendicular.
          ctx.rotate(-(a.rotation * Math.PI) / 180)
          ctx.fillStyle = 'rgba(199, 162, 78, 0.26)'
          ctx.strokeStyle = theme.select
          ctx.lineWidth = 1.5
          roundRect(ctx, -bw / 2, -bh / 2, bw, bh, Math.min(5, bh / 2))
          ctx.fill()
          ctx.stroke()
          if (z > 0.35 && bw > 46) {
            ctx.fillStyle = theme.fg
            ctx.font = '500 9px Inter, sans-serif'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(`✦ ${a.name}`, 0, a.mount === 'wall' ? -12 : 0)
          }
          ctx.restore()
        }
      }

      // Devices (im Fotoplan nur, wenn im Ebenen-Menü eingeschaltet)
      if (devicesShown(floor)) {
        const activeMode = doc.activeModeKey
        // Names are collected here and placed in a decluttered post-pass, so a
        // dense plan doesn't drown under overlapping labels.
        const deviceLabels: Array<{ x: number; y: number; name: string; sel: boolean; hov: boolean; supportsMode: boolean }> = []
        for (const d of floor.devices) {
          const entry = DEVICE_MAP[d.deviceId]
          const sel = selection.type === 'device' && selection.ids.includes(d.id)
          const hov = hoverDevice === d.id
          const livePos = (sel && isDragging)
            ? { x: d.position.x + dragOffsetRef.current.x, y: d.position.y + dragOffsetRef.current.y }
            : d.position
          const p = worldToScreen(livePos)
          const r = 14
          // Mode preview alpha
          const supportsMode =
            activeMode === 'auto' || (entry?.modeTags?.includes(activeMode) ?? false)
          // Read mode-state
          const ms = d.modeState?.[activeMode] as Record<string, string | number | boolean> | undefined
          const isOn = ms === undefined ? null : ms.on === true ? true : ms.on === false ? false : null
          const brightness = typeof ms?.brightness === 'number' ? ms.brightness : null
          const locked = typeof ms?.locked === 'boolean' ? ms.locked : null
          const armed = typeof ms?.armed === 'boolean' ? ms.armed : null

          drawDevicePin({
            ctx,
            cx: p.x, cy: p.y, r,
            category: entry?.category ?? 'other',
            deviceId: d.deviceId,
            selected: sel,
            hovered: hov,
            on: isOn,
            brightness,
            locked,
            armed,
            active: supportsMode,
            theme,
          })

          if (entry) deviceLabels.push({ x: p.x, y: p.y + r + 6, name: entry.name, sel, hov, supportsMode })
        }

        // ── Device labels — decluttered placement ──────────────────────────
        // Selected/hovered devices always show a crisp chip on top; ambient
        // names fill in only where they don't collide (and only once zoomed in
        // enough to read), so the plan stays clean instead of a wall of text.
        {
          const zoomNow = viewportRef.current.zoom
          // Overview stays icon-clean (names via hover/selection chips); ambient
          // names appear only as you zoom past this, then collision-managed.
          const AMBIENT_ZOOM = 0.9
          ctx.save()
          ctx.font = '500 10px Inter, sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'top'
          const boxes: Array<[number, number, number, number]> = []
          const hits = (x0: number, y0: number, x1: number, y1: number) =>
            boxes.some(([bx0, by0, bx1, by1]) => x0 < bx1 && x1 > bx0 && y0 < by1 && y1 > by0)
          // Place the most important labels first so ambient ones yield the
          // space: selected → hovered → active-mode devices → the rest.
          const prio = (l: typeof deviceLabels[number]) => (l.sel ? 3 : l.hov ? 2 : l.supportsMode ? 1 : 0)
          deviceLabels.sort((a, b) => prio(b) - prio(a))
          for (const L of deviceLabels) {
            const focused = L.sel || L.hov
            if (!focused && zoomNow < AMBIENT_ZOOM) continue
            const tw = ctx.measureText(L.name).width
            const x0 = L.x - tw / 2 - 5, x1 = L.x + tw / 2 + 5
            const y0 = L.y - 2, y1 = L.y + 14
            if (!focused && hits(x0, y0, x1, y1)) continue
            boxes.push([x0, y0, x1, y1])
            if (focused) {
              ctx.fillStyle = 'rgba(10,10,11,0.82)'
              roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 5); ctx.fill()
              ctx.strokeStyle = L.sel ? theme.accent : theme.selectSoft
              ctx.lineWidth = 1
              roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 5); ctx.stroke()
              ctx.globalAlpha = 1
              ctx.fillStyle = theme.fg
              ctx.fillText(L.name, L.x, L.y)
            } else {
              ctx.globalAlpha = L.supportsMode ? 0.9 : 0.4
              ctx.fillStyle = theme.fg
              ctx.fillText(L.name, L.x, L.y)
              ctx.globalAlpha = 1
            }
          }
          ctx.restore()
        }
      }

      // Labels (room labels) — pretty plate
      if (floor.layers.labels && !photo) {
        for (const l of floor.labels) {
          if (atelier && floor.rooms.some(r=>r.name===l.text && pointInPolygon(l.position,r.polygon))) continue
          const p = worldToScreen(l.position)
          drawRoomLabel(ctx, p.x, p.y, l.text, l.size ?? 16, theme)
        }
      }

      // Foto-Grundriss: Raumschilder als dunkle Glas-Chips mit Name und Fläche,
      // gewählter Raum mit goldener Kontur (wie im Zielbild).
      if (photo && floor.layers.walls) {
        const z = viewportRef.current.zoom
        ctx.save()
        // Wände als schwarzer Schnitt (Poché) wie im Zielbild — gestochen scharf über dem Foto.
        // Fenster: weißer Rahmen, hellblaues Glas mit leichtem Schein; Türen: Öffnung frei.
        const quad = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, h: number) => {
          const p = [worldToScreen({ x: x0 + nx * h, y: y0 + ny * h }), worldToScreen({ x: x1 + nx * h, y: y1 + ny * h }),
            worldToScreen({ x: x1 - nx * h, y: y1 - ny * h }), worldToScreen({ x: x0 - nx * h, y: y0 - ny * h })]
          ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); for (let k = 1; k < 4; k++) ctx.lineTo(p[k].x, p[k].y); ctx.closePath()
        }
        const glass: Array<() => void> = []
        ctx.fillStyle = '#121214'
        for (const wall of floor.walls) {
          if (selection.type === 'wall' && selection.ids.includes(wall.id)) continue
          const len = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y)
          if (len < 1) continue
          const ux = (wall.b.x - wall.a.x) / len, uy = (wall.b.y - wall.a.y) / len, nx = -uy, ny = ux
          const h = (wall.thickness ?? 12) / 2
          // Enden um die halbe Wandstärke verlängern: geschlossene Ecken ohne Gehrung.
          const ax = wall.a.x - ux * h, ay = wall.a.y - uy * h, bx = wall.b.x + ux * h, by = wall.b.y + uy * h
          const kind = wall.subtype ?? 'wall'
          if (kind === 'wall') { quad(ax, ay, bx, by, nx, ny, h); ctx.fill(); continue }
          const ow = Math.min(wall.openingWidth ?? len, len), mx = (wall.a.x + wall.b.x) / 2, my = (wall.a.y + wall.b.y) / 2
          const o0x = mx - ux * ow / 2, o0y = my - uy * ow / 2, o1x = mx + ux * ow / 2, o1y = my + uy * ow / 2
          if (ow < len - 1) {
            quad(ax, ay, o0x, o0y, nx, ny, h); ctx.fill()
            quad(o1x, o1y, bx, by, nx, ny, h); ctx.fill()
          }
          if (kind === 'window') glass.push(() => {
            ctx.save()
            ctx.shadowColor = 'rgba(160,214,255,0.85)'; ctx.shadowBlur = Math.max(4, 10 * z * 2)
            quad(o0x, o0y, o1x, o1y, nx, ny, h * 0.92); ctx.fillStyle = 'rgba(214,236,252,0.92)'; ctx.fill()
            ctx.shadowBlur = 0
            ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = Math.max(1, 1.4 * z * 2)
            for (const k of [-0.62, 0.62]) {
              const p = worldToScreen({ x: o0x + nx * h * k, y: o0y + ny * h * k }), q = worldToScreen({ x: o1x + nx * h * k, y: o1y + ny * h * k })
              ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke()
            }
            const p = worldToScreen({ x: o0x, y: o0y }), q = worldToScreen({ x: o1x, y: o1y })
            ctx.strokeStyle = 'rgba(120,186,240,0.95)'; ctx.lineWidth = Math.max(1, 1.2 * z * 2)
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke()
            ctx.restore()
          })
        }
        glass.forEach((g) => g())
        // Türanschläge als feine Bögen über dem Foto: Blatt schlägt in den Raum,
        // der kein Flur ist; Außentüren nach innen.
        const corridor = /flur|diele|gang|eingang|korridor/i
        for (const wall of floor.walls) {
          if (wall.subtype !== 'door') continue
          const len = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y)
          if (len < 1) continue
          const ux = (wall.b.x - wall.a.x) / len, uy = (wall.b.y - wall.a.y) / len
          const ow = Math.min(wall.openingWidth ?? 90, len), mx = (wall.a.x + wall.b.x) / 2, my = (wall.a.y + wall.b.y) / 2
          const nx = -uy, ny = ux
          // Breite Türen (≥ 1,40 m) sind Schiebetüren (3D: verglast) — zwei Flügel statt Drehbogen.
          if (ow >= 140) {
            const W = (t: number, o: number) => worldToScreen({ x: mx + ux * t + nx * o, y: my + uy * t + ny * o })
            ctx.lineWidth = 2.2
            ctx.strokeStyle = 'rgba(255,252,246,0.92)'
            for (const [t0, t1, o] of [[-ow / 2, ow * 0.06, 3.5], [-ow * 0.06, ow / 2, -3.5]]) {
              const p0 = W(t0, o), p1 = W(t1, o)
              ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke()
            }
            const a = W(ow * 0.08, 16), b = W(ow * 0.3, 16)
            ctx.lineWidth = 1.1
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y)
            const hx = (a.x - b.x) / (Math.hypot(a.x - b.x, a.y - b.y) || 1), hy = (a.y - b.y) / (Math.hypot(a.x - b.x, a.y - b.y) || 1)
            ctx.moveTo(b.x + (hx - hy) * 6, b.y + (hy + hx) * 6); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x + (hx + hy) * 6, b.y + (hy - hx) * 6)
            ctx.stroke()
            continue
          }
          const side = (k: number) => floor.rooms.find((r) => r.polygon.length >= 3 && pointInPolygon({ x: mx + nx * 30 * k, y: my + ny * 30 * k }, r.polygon))
          const A = side(1), B = side(-1)
          const sgn = !A ? -1 : B && corridor.test(A.name) && !corridor.test(B.name) ? -1 : 1
          const hinge = worldToScreen({ x: mx - ux * ow / 2, y: my - uy * ow / 2 })
          const open = worldToScreen({ x: mx - ux * ow / 2 + nx * sgn * ow, y: my - uy * ow / 2 + ny * sgn * ow })
          const a0 = Math.atan2(uy, ux), a1 = Math.atan2(ny * sgn, nx * sgn)
          let d = a1 - a0
          while (d > Math.PI) d -= 2 * Math.PI
          while (d < -Math.PI) d += 2 * Math.PI
          ctx.strokeStyle = 'rgba(255,252,246,0.78)'
          ctx.lineWidth = 1.1
          ctx.beginPath()
          ctx.arc(hinge.x, hinge.y, ow * z, a0, a1, d < 0)
          ctx.stroke()
          ctx.lineWidth = 2
          ctx.strokeStyle = 'rgba(255,252,246,0.92)'
          ctx.beginPath()
          ctx.moveTo(hinge.x, hinge.y)
          ctx.lineTo(open.x, open.y)
          ctx.stroke()
        }
        // Maßketten außen: Gesamtmaß oben und links, Teilmaße aus den Fassaden-
        // wänden unten und rechts (wie im Zielbild).
        const pts = floor.walls.flatMap((wl) => [wl.a, wl.b])
        if ((dimensions || !atelier) && pts.length >= 2 && z > 0.12) {
          const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x))
          const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y))
          const edge = (sel: (wl: Wall) => boolean, key: 'x' | 'y', lo: number, hi: number) =>
            [...new Set([lo, hi, ...floor.walls.filter(sel).flatMap((wl) => [wl.a[key], wl.b[key]])])].sort((p, q) => p - q)
          const bottom = edge((wl) => Math.abs(wl.a.y - maxY) < 1 && Math.abs(wl.b.y - maxY) < 1, 'x', minX, maxX)
          const right = edge((wl) => Math.abs(wl.a.x - maxX) < 1 && Math.abs(wl.b.x - maxX) < 1, 'y', minY, maxY)
          const gap = Math.min(26 + 18 * z, Math.max(10, w * .047))
          ctx.strokeStyle = 'rgba(244,240,232,0.78)'
          ctx.fillStyle = '#f4f0e8'
          ctx.lineWidth = 1
          ctx.font = '500 13px "Inter", -apple-system, system-ui, sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'bottom'
          // Pfeilspitzen an beiden Enden + kurze Querstriche — Maßlinien wie im Zielbild.
          const arrow = (x: number, y: number, dx: number, dy: number) => {
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * 7 - dy * 3, y - dy * 7 + dx * 3); ctx.lineTo(x - dx * 7 + dy * 3, y - dy * 7 - dx * 3); ctx.closePath(); ctx.fill()
          }
          const hChain = (xs: number[], y: number, below: boolean) => {
            ctx.textBaseline = below ? 'top' : 'bottom'
            for (let i = 0; i < xs.length - 1; i++) {
              const a = worldToScreen({ x: xs[i], y: 0 }).x, b = worldToScreen({ x: xs[i + 1], y: 0 }).x
              ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(b, y); ctx.moveTo(a, y - 6); ctx.lineTo(a, y + 6); ctx.moveTo(b, y - 6); ctx.lineTo(b, y + 6); ctx.stroke()
              if (b - a > 24) { arrow(a, y, -1, 0); arrow(b, y, 1, 0) }
              if (b - a > 46) ctx.fillText(lenText(xs[i + 1] - xs[i]), (a + b) / 2, below ? y + 7 : y - 5)
            }
          }
          const vChain = (ys: number[], x: number, _total: boolean) => {
            for (let i = 0; i < ys.length - 1; i++) {
              const a = worldToScreen({ x: 0, y: ys[i] }).y, b = worldToScreen({ x: 0, y: ys[i + 1] }).y
              ctx.beginPath(); ctx.moveTo(x, a); ctx.lineTo(x, b); ctx.moveTo(x - 6, a); ctx.lineTo(x + 6, a); ctx.moveTo(x - 6, b); ctx.lineTo(x + 6, b); ctx.stroke()
              if (b - a > 24) { arrow(x, a, 0, -1); arrow(x, b, 0, 1) }
              if (b - a > 46) { ctx.save(); ctx.translate(x - 5, (a + b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(lenText(ys[i + 1] - ys[i]), 0, 0); ctx.restore() }
            }
          }
          // Rechte Kette: Beschriftung außen (rechts der Linie), aufwärts gelesen wie im Zielbild.
          const vChainR = (ys: number[], x: number) => {
            for (let i = 0; i < ys.length - 1; i++) {
              const a = worldToScreen({ x: 0, y: ys[i] }).y, b = worldToScreen({ x: 0, y: ys[i + 1] }).y
              ctx.beginPath(); ctx.moveTo(x, a); ctx.lineTo(x, b); ctx.moveTo(x - 6, a); ctx.lineTo(x + 6, a); ctx.moveTo(x - 6, b); ctx.lineTo(x + 6, b); ctx.stroke()
              if (b - a > 24) { arrow(x, a, 0, -1); arrow(x, b, 0, 1) }
              if (b - a > 46) { ctx.save(); ctx.translate(x + 5, (a + b) / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = 'top'; ctx.fillText(lenText(ys[i + 1] - ys[i]), 0, 0); ctx.restore() }
            }
          }
          // Außenflächen (Terrasse) ohne Wände liegen sonst unter den Maßketten — Ketten dahinter legen.
          const outPts = floor.rooms.filter((r) => r.zoneType === 'outdoor').flatMap((r) => r.polygon)
          const oMinY = Math.min(minY, ...outPts.map((p) => p.y)), oMaxY = Math.max(maxY, ...outPts.map((p) => p.y))
          const oMinX = Math.min(minX, ...outPts.map((p) => p.x)), oMaxX = Math.max(maxX, ...outPts.map((p) => p.x))
          const top = worldToScreen({ x: 0, y: oMinY }).y - gap, left = worldToScreen({ x: oMinX, y: 0 }).x - gap
          const bot = worldToScreen({ x: 0, y: oMaxY }).y + gap, rgt = worldToScreen({ x: oMaxX, y: 0 }).x + gap
          hChain([minX, maxX], top, false)
          vChain([minY, maxY], left, true)
          ctx.textBaseline = 'top'
          if (bottom.length > 2) hChain(bottom, bot, true)
          if (right.length > 2) { ctx.save(); ctx.textBaseline = 'top'; vChainR(right, rgt) ; ctx.restore() }
        }
        ctx.restore()
      }

      if (photo || atelier) {
        const labs = floor.layers.labels ? floor.labels : []
        const z0chip = viewportRef.current.zoom
        ctx.save()
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        // The active room has first choice of space. Keep labels inside their own rooms.
        const placed: {x:number; y:number; w:number; h:number}[] = []
        // Reserve the selection and its handles before placing room tags.
        if (selection.type === 'furniture') for (const piece of floor.furniture) {
          if (!selection.ids.includes(piece.id)) continue
          const [w,h] = piece.size ?? FURN_MAP[piece.furnitureId]?.size ?? [60,60]
          const a = (piece.rotation ?? 0)*Math.PI/180
          const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a))
          placed.push({...worldToScreen(piece.position), w:(w*c+h*s)*z0chip+28, h:(h*c+w*s)*z0chip+58})
        }
        const active = selection.type === 'room' ? selection.ids[0] : undefined
        const ordered = active ? [...floor.rooms].sort((a,b) => Number(b.id === active) - Number(a.id === active)) : floor.rooms
        for (const room of ordered) {
          if (room.polygon.length < 3) continue
          const pts = room.polygon.map((p) => worldToScreen(p))
          if (selection.type === 'room' && selection.ids.includes(room.id)) {
            ctx.beginPath()
            pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
            ctx.closePath()
            ctx.fillStyle = 'rgba(83,212,191,0.15)'
            ctx.fill()
            ctx.strokeStyle = '#65e8d2'
            ctx.lineWidth = 2
            ctx.stroke()
          }
          if (!floor.layers.labels) continue
          const own = labs.find((l) => l.text===room.name && pointInPolygon(l.position, room.polygon))
          const p = own ? worldToScreen(own.position) : { x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length }
          const name = room.name
          const area = AREA_FMT.format(roomAreaM2(room.polygon)) + ' m²'
          const big = z0chip >= 0.55
          const compact = (z0chip < .39 || (!photo && !dimensions)) && room.id !== active
          const f1 = compact ? (big ? 13 : 11) : big ? 14 : 12, f2 = big ? 13 : 11
          ctx.font = `500 ${f1}px "Instrument Sans", -apple-system, system-ui, sans-serif`
          const w1 = ctx.measureText(name).width
          ctx.font = `400 ${f2}px "Instrument Sans", -apple-system, system-ui, sans-serif`
          const w2 = ctx.measureText(area).width
          const bw = compact ? w1 + 11 : Math.max(w1, w2) + (big ? 26 : 20)
          const bh = compact ? 22 : big ? 44 : 36
          const y = [0, -bh*.6, bh*.6, -bh-3, bh+3, -bh*2, bh*2, -bh*3, bh*3, -bh*4, bh*4].map(dy => p.y+dy).find(y =>
            pointInPolygon({x:p.x,y},pts) &&
            !placed.some(l => Math.abs(l.x-p.x) < (l.w+bw)/2+3 && Math.abs(l.y-y) < (l.h+bh)/2+3))
          if (y === undefined) continue
          p.y = y
          placed.push({x:p.x, y, w:bw, h:bh})
          ctx.save()
          ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2
          ctx.fillStyle = room.id===active ? '#185c54' : photo ? 'rgba(16,28,33,0.84)' : '#fffef9f5'
          roundRect(ctx, p.x - bw / 2, p.y - bh / 2, bw, bh, 7)
          ctx.fill()
          ctx.restore()
          ctx.fillStyle = photo || room.id===active ? '#f6f2ea' : '#203633'
          ctx.font = `500 ${f1}px "Instrument Sans", -apple-system, system-ui, sans-serif`
          ctx.fillText(name, p.x, p.y - (compact ? 0 : big ? 9 : 7))
          if (compact) continue
          ctx.fillStyle = photo || room.id===active ? '#e6dfd3' : '#405755'
          ctx.font = `400 ${f2}px "Instrument Sans", -apple-system, system-ui, sans-serif`
          ctx.fillText(area, p.x, p.y + (big ? 10 : 9))
        }
        ctx.restore()
      }

      if (isDragging && (selection.type === 'device' || selection.type === 'furniture') && selection.ids.length === 1) {
        const SNAP_THRESHOLD = 4 // cm (in world space)
        // Compute the dragged item's CURRENT center (committed position + live drag offset)
        let cur: Point | null = null
        if (selection.type === 'device') {
          const it = floor.devices.find((d) => d.id === selection.ids[0])
          if (it) cur = { x: it.position.x + dragOffsetRef.current.x, y: it.position.y + dragOffsetRef.current.y }
        } else {
          const it = floor.furniture.find((f) => f.id === selection.ids[0])
          if (it) cur = { x: it.position.x + dragOffsetRef.current.x, y: it.position.y + dragOffsetRef.current.y }
        }
        if (cur) {
          // Collect candidate positions of OTHER objects (devices + furniture)
          const others: Point[] = []
          for (const d of floor.devices) if (selection.ids[0] !== d.id) others.push(d.position)
          for (const f of floor.furniture) if (selection.ids[0] !== f.id) others.push(f.position)
          // Vertical alignment (matching X)
          for (const o of others) {
            if (Math.abs(o.x - cur.x) <= SNAP_THRESHOLD) {
              const sp = worldToScreen({ x: o.x, y: 0 })
              drawAlignmentLine(ctx, 'v', sp.x, w, h)
              break
            }
          }
          // Horizontal alignment (matching Y)
          for (const o of others) {
            if (Math.abs(o.y - cur.y) <= SNAP_THRESHOLD) {
              const sp = worldToScreen({ x: 0, y: o.y })
              drawAlignmentLine(ctx, 'h', sp.y, w, h)
              break
            }
          }
        }
      }

      // Rotation handle for the single selected device/furniture
      if (tool === 'select' && (selection.type === 'device' || selection.type === 'furniture') && selection.ids.length === 1) {
        const handle = rotationHandleScreen()
        const sc = selectedSingleCenter()
        if (handle && sc) {
          const cx = (sc.pos.x + (isDragging ? dragOffsetRef.current.x : 0)) * viewportRef.current.zoom + viewportRef.current.offsetX
          const cy = (sc.pos.y + (isDragging ? dragOffsetRef.current.y : 0)) * viewportRef.current.zoom + viewportRef.current.offsetY
          // Connector line
          ctx.strokeStyle = isRotating ? theme.select : theme.selectSoft
          ctx.lineWidth = 1.2
          ctx.setLineDash(isRotating ? [] : [3, 3])
          ctx.beginPath()
          ctx.moveTo(cx, cy)
          ctx.lineTo(handle.x, handle.y)
          ctx.stroke()
          ctx.setLineDash([])
          // Handle disc
          ctx.save()
          ctx.shadowColor = theme.shadow
          ctx.shadowBlur = 8
          ctx.shadowOffsetY = 1.5
          ctx.fillStyle = isRotating ? theme.select : theme.surface
          ctx.beginPath()
          ctx.arc(handle.x, handle.y, 8, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
          ctx.strokeStyle = theme.select
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(handle.x, handle.y, 8, 0, Math.PI * 2)
          ctx.stroke()
          // Curved arrow inside handle
          ctx.strokeStyle = isRotating ? theme.handleOn : theme.select
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(handle.x, handle.y, 4, Math.PI * 0.2, Math.PI * 1.8)
          ctx.stroke()
          // Tiny arrowhead
          ctx.fillStyle = isRotating ? theme.handleOn : theme.select
          ctx.beginPath()
          ctx.moveTo(handle.x + 4 * Math.cos(Math.PI * 1.8), handle.y + 4 * Math.sin(Math.PI * 1.8))
          ctx.lineTo(handle.x + 6, handle.y - 2)
          ctx.lineTo(handle.x + 2, handle.y - 2)
          ctx.closePath()
          ctx.fill()

          // While rotating, show angle pill
          if (isRotating) {
            const total = ((sc.rot ?? 0) + rotationOffsetRef.current) % 360
            const text = `${Math.round(total)}°`
            ctx.save()
            ctx.font = '500 11px JetBrains Mono, monospace'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            const tw = ctx.measureText(text).width + 14
            ctx.shadowColor = theme.shadow
            ctx.shadowBlur = 6
            ctx.fillStyle = theme.surface
            roundRect(ctx, handle.x - tw / 2, handle.y - 28, tw, 18, 9)
            ctx.fill()
            ctx.shadowBlur = 0
            ctx.strokeStyle = theme.selectSoft
            ctx.lineWidth = 1
            roundRect(ctx, handle.x - tw / 2, handle.y - 28, tw, 18, 9)
            ctx.stroke()
            ctx.fillStyle = theme.fg
            ctx.fillText(text, handle.x, handle.y - 19)
            ctx.restore()
          }
        }
      }

      // Resize handles for the selected single FURNITURE item
      if (tool === 'select' && selection.type === 'furniture' && selection.ids.length === 1) {
        const handles = resizeHandlesScreen()
        if (handles) {
          // Bounding box outline (subtle dashed)
          ctx.save()
          ctx.strokeStyle = theme.selectSoft
          ctx.lineWidth = 1
          ctx.setLineDash([4, 4])
          ctx.beginPath()
          for (let i = 0; i < handles.length; i++) {
            const p = handles[i]
            // Draw the box by connecting the perimeter handles in order:
            // nw → n → ne → e → se → s → sw → w → nw
            if (i === 0) ctx.moveTo(p.x, p.y)
            else ctx.lineTo(p.x, p.y)
          }
          ctx.closePath()
          ctx.stroke()
          ctx.setLineDash([])
          ctx.restore()
          // Each handle as a small white square with brass border
          for (const h of handles) {
            ctx.save()
            ctx.shadowColor = theme.shadow
            ctx.shadowBlur = 4
            ctx.shadowOffsetY = 1
            const isCorner = h.anchor.length === 2
            const r = isCorner ? 5 : 4
            ctx.fillStyle = (isResizing && resizeAnchorRef.current === h.anchor) ? theme.select : theme.handleFill
            ctx.fillRect(h.x - r, h.y - r, r * 2, r * 2)
            ctx.restore()
            ctx.strokeStyle = theme.select
            ctx.lineWidth = 1.5
            ctx.strokeRect(h.x - r, h.y - r, r * 2, r * 2)
          }

          // While resizing show size pill
          if (isResizing && resizeLiveRef.current.w > 0) {
            const text = `${Math.round(resizeLiveRef.current.w)} × ${Math.round(resizeLiveRef.current.h)} cm`
            const pillX = handles[5].x  // 's' handle
            const pillY = handles[5].y + 18
            ctx.save()
            ctx.font = '500 11px JetBrains Mono, monospace'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            const tw = ctx.measureText(text).width + 14
            ctx.shadowColor = theme.shadow
            ctx.shadowBlur = 6
            ctx.fillStyle = theme.surface
            roundRect(ctx, pillX - tw / 2, pillY - 9, tw, 18, 9)
            ctx.fill()
            ctx.shadowBlur = 0
            ctx.strokeStyle = theme.selectSoft
            ctx.lineWidth = 1
            roundRect(ctx, pillX - tw / 2, pillY - 9, tw, 18, 9)
            ctx.stroke()
            ctx.fillStyle = theme.fg
            ctx.fillText(text, pillX, pillY)
            ctx.restore()
          }
        }
      }

      // Wall / Door / Window preview
      if ((tool === 'wall' || tool === 'door' || tool === 'window') && wallStart && mouseRef.current) {
        const a = worldToScreen(wallStart)
        const b = worldToScreen(snapWorld(mouseRef.current))
        const col = tool === 'door' ? 'rgba(46, 229, 157, 0.85)'
                  : tool === 'window' ? 'rgba(232, 200, 121, 0.85)'
                  : theme.selectSoft
        ctx.strokeStyle = col
        ctx.setLineDash(tool === 'window' ? [3, 3] : [6, 6])
        ctx.lineWidth = tool === 'wall' ? 2 : 4
        ctx.lineCap = 'round'
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
        ctx.setLineDash([])
        const d = Math.hypot(wallStart.x - mouseRef.current.x, wallStart.y - mouseRef.current.y)
        const tlabel = tool === 'door' ? 'Tür' : tool === 'window' ? 'Fenster' : ''
        ctx.fillStyle = col.replace(/0\.[0-9]+\)/, '1)')
        ctx.font = '11px JetBrains Mono, monospace'
        ctx.textAlign = 'center'
        ctx.fillText(`${tlabel} ${Math.round(d)} cm`.trim(), (a.x + b.x) / 2, (a.y + b.y) / 2 - 8)
      }

      // Terrace / room rectangle preview
      if ((tool === 'terrace' || tool === 'room') && terraceStart && mouseRef.current) {
        const a = worldToScreen(terraceStart)
        const b = worldToScreen(snapWorld(mouseRef.current))
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
        const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
        ctx.fillStyle = theme.zoneFill
        ctx.fillRect(x, y, w, h)
        ctx.strokeStyle = theme.zoneStroke
        ctx.lineWidth = 2
        ctx.setLineDash([8, 4])
        ctx.strokeRect(x, y, w, h)
        ctx.setLineDash([])
        const dw = Math.abs(terraceStart.x - snapWorld(mouseRef.current).x)
        const dh = Math.abs(terraceStart.y - snapWorld(mouseRef.current).y)
        ctx.fillStyle = theme.zoneLabel
        ctx.font = '11px JetBrains Mono, monospace'
        ctx.textAlign = 'center'
        ctx.fillText(tool === 'room' ? `Raum ${lenText(dw, false)} × ${lenText(dh)}` : `Terrasse ${Math.round(dw)} × ${Math.round(dh)} cm`, x + w / 2, y + h / 2)
      }

      // Measure tool — line + length + per-axis breakdown
      if (tool === 'measure' && measureStart) {
        const live = measureEnd ?? mouseRef.current
        if (live) {
          const a = worldToScreen(measureStart)
          const b = worldToScreen(live)
          // Crisp accent ruler line
          ctx.strokeStyle = theme.select
          ctx.lineWidth = 2
          ctx.setLineDash([8, 4])
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
          ctx.setLineDash([])
          // End caps
          ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, Math.PI * 2); ctx.fill()
          ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fill()
          // Length label with backdrop
          const d = Math.hypot(measureStart.x - live.x, measureStart.y - live.y)
          const dx = Math.abs(measureStart.x - live.x)
          const dy = Math.abs(measureStart.y - live.y)
          const text = `${Math.round(d)} cm  (${Math.round(dx)} × ${Math.round(dy)})`
          ctx.font = '11px JetBrains Mono, monospace'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          const tx = (a.x + b.x) / 2
          const ty = (a.y + b.y) / 2 - 14
          const tw = ctx.measureText(text).width + 12
          ctx.fillStyle = 'rgba(11, 15, 20, 0.88)'
          ctx.fillRect(tx - tw / 2, ty - 9, tw, 18)
          ctx.fillStyle = theme.measure
          ctx.fillText(text, tx, ty)
        }
      }

      // Device / Furniture placement preview
      const mouse = mouseRef.current
      if (mouse && tool === 'device' && hoverDevice) {
        const p = worldToScreen(snapWorld(mouse))
        ctx.strokeStyle = theme.selectSoft
        ctx.setLineDash([4, 4]); ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.stroke()
        ctx.setLineDash([])
      }
      if (mouse && tool === 'furniture' && hoverFurn) {
        const entry = FURN_MAP[hoverFurn]
        if (entry) {
          const [fw, fh] = entry.size
          const p = worldToScreen(snapWorld(mouse))
          const sw = fw * viewportRef.current.zoom
          const sh = fh * viewportRef.current.zoom
          ctx.strokeStyle = theme.selectSoft
          ctx.setLineDash([4, 4]); ctx.lineWidth = 2
          ctx.strokeRect(p.x - sw / 2, p.y - sh / 2, sw, sh)
          ctx.setLineDash([])
        }
      }

      if (!atelier) {
        // HUD
        ctx.fillStyle = 'rgba(174, 185, 201, 0.5)'
        ctx.font = '10px JetBrains Mono, monospace'
        ctx.textAlign = 'left'
        const zoomPct = (viewportRef.current.zoom * 100).toFixed(0)
        const counts = `${floor.devices.length}D · ${floor.furniture.length}F · ${floor.walls.length}W`
        ctx.fillText(`${floor.name} · ${zoomPct}% · ${counts}`, 14, h - 14)
        // Mouse cm position (right-aligned)
        if (mouseRef.current) {
          ctx.textAlign = 'right'
          ctx.fillText(
            `x ${Math.round(mouseRef.current.x)} cm  y ${Math.round(mouseRef.current.y)} cm`,
            w - 14, h - 14,
          )
        }
      }
    }

    needsRedraw.current = true
    rafRef.current = requestAnimationFrame(frame)

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, floor, atelier, dimensions, photo, size.w, size.h, tool, wallStart, terraceStart, measureStart, measureEnd, hoverDevice, hoverFurn, isDragging, isRotating, isResizing, selection.ids.join(','), selection.type, unit, photoDevices])

  // Force redraw on state changes
  useEffect(() => {
    needsRedraw.current = true
  }, [doc, floor, size, viewport, selection, tool, wallStart, terraceStart, measureStart, measureEnd, hoverDevice, hoverFurn, isDragging, isRotating, isResizing, timeOfDay, dimensions, photo, unit, photoDevices])

  // ───── Pointer events ─────
  function getLocalXY(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = (e.target as HTMLCanvasElement).getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button===2) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const { x, y } = getLocalXY(e)
    const world = screenToWorld(x, y)
    dragStart.current = { x, y }
    dragLast.current = { x, y }

    if (spaceDown.current || e.button === 1 || tool === 'pan') {
      setIsPanning(true); return
    }

    if (tool === 'select') {
      // Check rotation handle first (when one item is selected)
      if (selection.ids.length === 1 && (selection.type === 'device' || selection.type === 'furniture')) {
        const handle = rotationHandleScreen()
        if (handle) {
          const dx = x - handle.x
          const dy = y - handle.y
          if (dx * dx + dy * dy <= 12 * 12) {
            // Begin rotation drag
            const sc = selectedSingleCenter()
            if (sc) {
              // angle from item center to mouse, in screen-space (which matches world up to scale)
              const cx = sc.pos.x * viewportRef.current.zoom + viewportRef.current.offsetX
              const cy = sc.pos.y * viewportRef.current.zoom + viewportRef.current.offsetY
              rotationStartAngleRef.current = Math.atan2(y - cy, x - cx)
              rotationOffsetRef.current = 0
              setIsRotating(true)
            }
            return
          }
        }
      }

      // Check resize handles for furniture
      if (selection.type === 'furniture' && selection.ids.length === 1) {
        const handles = resizeHandlesScreen()
        if (handles) {
          for (const h of handles) {
            const dx = x - h.x
            const dy = y - h.y
            const r = h.anchor.length === 2 ? 7 : 6  // hit-radius slightly larger than visible
            if (dx * dx + dy * dy <= r * r) {
              const f = floor!.furniture.find((fi) => fi.id === selection.ids[0])!
              const entry = FURN_MAP[f.furnitureId]
              const [w0, h0] = f.size ?? entry?.size ?? [60, 60]
              resizeAnchorRef.current = h.anchor
              resizeOriginalRef.current = {
                w: w0, h: h0,
                cx: f.position.x, cy: f.position.y,
                rot: f.rotation ?? 0,
              }
              resizeStartWorldRef.current = world
              resizeLiveRef.current = { w: w0, h: h0, dx: 0, dy: 0 }
              setIsResizing(true)
              return
            }
          }
        }
      }

      const hit = hitTest(world)
      if (hit) {
        const additive = e.shiftKey
        const current = selection
        let ids = [hit.id]
        if (additive && current.type === hit.type) {
          ids = current.ids.includes(hit.id)
            ? current.ids.filter((i) => i !== hit.id)
            : [...current.ids, hit.id]
        }
        setSelection({ type: hit.type, ids })
        // Rooms are selected for editing but not dragged (polygon move is not supported here)
        if (hit.type !== 'room' && !(hit.type==='furniture' && floor?.furniture.find(f=>f.id===hit.id)?.locked)) setIsDragging(true)
      } else {
        setSelection({ type: null, ids: [] })
      }
      return
    }

    if (tool === 'wall' || tool === 'door' || tool === 'window') {
      const snapped = snapWorld(world)
      if (atelier && tool === 'wall') {
        const first=chain.current[0]
        const close=first && chain.current.length>=3 && dist(snapped,first)*viewportRef.current.zoom<18
        const point=close ? first : snapped
        if(wallStart && dist(wallStart,point)<1)return
        if(wallStart)addWall(wallStart,point)
        if(close){
          addRoom([...chain.current],doc?.title || 'Raum')
          chain.current=[];setWallStart(null);setTool('select')
        }else{
          chain.current=[...(wallStart?chain.current:[]),point];setWallStart(point)
        }
        return
      }
      if (!wallStart) setWallStart(snapped)
      else {
        const subtype = tool === 'door' ? 'door' : tool === 'window' ? 'window' : 'wall'
        addWall(wallStart, snapped, 14, subtype as WallSubtype)
        setWallStart(null)
      }
      return
    }

    // Raum als Rechteck (Werkzeugleiste „Raum", Claude Runde 8): zwei Ecken → vier Wände + Raum
    // in einem Schritt (ein Rückgängig).
    if (tool === 'room') {
      const snapped = snapWorld(world)
      if (!terraceStart) { setTerraceStart(snapped); return }
      const minX = Math.min(terraceStart.x, snapped.x), maxX = Math.max(terraceStart.x, snapped.x)
      const minY = Math.min(terraceStart.y, snapped.y), maxY = Math.max(terraceStart.y, snapped.y)
      setTerraceStart(null)
      if (maxX - minX < 60 || maxY - minY < 60) return
      const rid = addRectRoom({ x: minX, y: minY }, { x: maxX, y: maxY })
      if (rid) setSelection({ type: 'room', ids: [rid] })
      setTool('select')
      return
    }

    if (tool === 'terrace') {
      const snapped = snapWorld(world)
      if (!terraceStart) {
        setTerraceStart(snapped)
      } else {
        // Build a rectangle polygon from the two opposite corners
        const x1 = terraceStart.x, y1 = terraceStart.y
        const x2 = snapped.x, y2 = snapped.y
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2)
        const minY = Math.min(y1, y2), maxY = Math.max(y1, y2)
        if (maxX - minX > 20 && maxY - minY > 20) {
          addRoom(
            [
              { x: minX, y: minY },
              { x: maxX, y: minY },
              { x: maxX, y: maxY },
              { x: minX, y: maxY },
            ],
            'Terrasse',
            'outdoor',
          )
          pushToast({ kind: 'success', title: 'Terrasse erstellt', description: 'Frei gestaltbar — platziere Outdoor-Möbel & Geräte.' })
        }
        setTerraceStart(null)
      }
      return
    }

    if (tool === 'measure') {
      const snapped = snapWorld(world)
      if (!measureStart) {
        setMeasureStart(snapped)
        setMeasureEnd(null)
      } else if (!measureEnd) {
        setMeasureEnd(snapped)
      } else {
        // Third click → start a fresh measurement
        setMeasureStart(snapped)
        setMeasureEnd(null)
      }
      return
    }

    if (tool === 'device' && hoverDevice) {
      // v18 — try wall-snap first, fallback to grid-snap
      const wallSnapped = snapToWall(world)
      const finalPos = wallSnapped.x !== world.x || wallSnapped.y !== world.y
        ? wallSnapped
        : snapWorld(world)
      const id=addDevice(hoverDevice, finalPos)
      if(atelier){setSelection({type:'device',ids:[id]});setTool('select')}
      cinematicReact(e.clientX, e.clientY, 'place')
      return
    }
    if (tool === 'furniture' && hoverFurn) {
      const entry = FURN_MAP[hoverFurn]
      const id=addFurniture(hoverFurn, snapWorld(world), entry?.size)
      if(atelier){setSelection({type:'furniture',ids:[id]});setTool('select')}
      cinematicReact(e.clientX, e.clientY, 'place')
      return
    }
    if (tool === 'label') {
      // Eingabefeld direkt im Plan statt Browser-Dialog (Claude, Runde 8).
      const { x, y } = getLocalXY(e)
      setLabelDraft({ world: snapWorld(world), x, y, text: '' })
      return
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocalXY(e)
    const world = screenToWorld(x, y)
    mouseRef.current = world
    needsRedraw.current = true

    // Broadcast our cursor to peers (throttled inside the hook).
    if (publishCursor && floor) {
      publishCursor(world.x, world.y, floor.id, tool)
    }

    if (isPanning && dragLast.current) {
      const dx = x - dragLast.current.x
      const dy = y - dragLast.current.y
      setViewport({ offsetX: viewportRef.current.offsetX + dx, offsetY: viewportRef.current.offsetY + dy })
      dragLast.current = { x, y }
      return
    }

    if (isDragging && dragLast.current && selection.type) {
      const prev = screenToWorld(dragLast.current.x, dragLast.current.y)
      const dx = world.x - prev.x
      const dy = world.y - prev.y
      if (dx !== 0 || dy !== 0) {
        dragOffsetRef.current.x += dx
        dragOffsetRef.current.y += dy
        needsRedraw.current = true
      }
      dragLast.current = { x, y }
      return
    }

    if (isRotating) {
      const sc = selectedSingleCenter()
      if (sc) {
        const cx = sc.pos.x * viewportRef.current.zoom + viewportRef.current.offsetX
        const cy = sc.pos.y * viewportRef.current.zoom + viewportRef.current.offsetY
        const angle = Math.atan2(y - cy, x - cx)
        let delta = ((angle - rotationStartAngleRef.current) * 180) / Math.PI
        // Snap to 15° while holding shift
        if (e.shiftKey) delta = Math.round(delta / 15) * 15
        rotationOffsetRef.current = delta
        needsRedraw.current = true
      }
      return
    }

    if (isResizing && resizeOriginalRef.current && resizeStartWorldRef.current && resizeAnchorRef.current) {
      const orig = resizeOriginalRef.current
      const start = resizeStartWorldRef.current
      // Translate world delta into the item's local frame (account for rotation).
      const dwx = world.x - start.x
      const dwy = world.y - start.y
      const cosR = Math.cos(orig.rot * Math.PI / 180)
      const sinR = Math.sin(orig.rot * Math.PI / 180)
      // Rotate world delta by -rot to get local delta
      const dlx = dwx * cosR + dwy * sinR
      const dly = -dwx * sinR + dwy * cosR
      const a = resizeAnchorRef.current
      // Decide which sides this anchor moves.
      // For a north handle, dragging up reduces height + shifts center up.
      let newW = orig.w
      let newH = orig.h
      let cdx = 0  // center delta in local frame
      let cdy = 0
      if (a.includes('e')) { newW = orig.w + dlx; cdx = dlx / 2 }
      if (a.includes('w')) { newW = orig.w - dlx; cdx = dlx / 2 }
      if (a.includes('s')) { newH = orig.h + dly; cdy = dly / 2 }
      if (a.includes('n')) { newH = orig.h - dly; cdy = dly / 2 }
      // Clamp min size; if negative, freeze at min and don't move center past it.
      const minSize = 10
      if (newW < minSize) {
        if (a.includes('w')) cdx -= (minSize - newW) / 2
        else                 cdx += (minSize - newW) / 2
        newW = minSize
      }
      if (newH < minSize) {
        if (a.includes('n')) cdy -= (minSize - newH) / 2
        else                 cdy += (minSize - newH) / 2
        newH = minSize
      }
      // Shift+resize = uniform aspect-ratio scale around opposite corner
      if (e.shiftKey && a.length === 2) {
        // Use the larger ratio of (newW/orig.w, newH/orig.h)
        const rW = newW / orig.w
        const rH = newH / orig.h
        const r = (Math.abs(rW - 1) > Math.abs(rH - 1)) ? rW : rH
        newW = orig.w * r
        newH = orig.h * r
        // Recompute center offset relative to the chosen anchor
        const sx = a.includes('w') ? -1 : 1
        const sy = a.includes('n') ? -1 : 1
        cdx = sx * (newW - orig.w) / 2
        cdy = sy * (newH - orig.h) / 2
      }
      // Convert local center delta back to world delta
      const cdwx = cdx * cosR - cdy * sinR
      const cdwy = cdx * sinR + cdy * cosR
      resizeLiveRef.current = { w: newW, h: newH, dx: cdwx, dy: cdwy }
      needsRedraw.current = true
      return
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.releasePointerCapture(e.pointerId)
    // Commit drag offset
    if (isDragging && (dragOffsetRef.current.x !== 0 || dragOffsetRef.current.y !== 0)) {
      const settings = doc?.settings
      let dx = dragOffsetRef.current.x
      let dy = dragOffsetRef.current.y
      if (settings?.snap) {
        const g = settings.snapStep
        dx = Math.round(dx / g) * g
        dy = Math.round(dy / g) * g
        if (dx !== 0 || dy !== 0) playSound('thud') // the piece locks into the grid
      }
      moveSelection(dx, dy)
    }
    // Commit rotation
    if (isRotating && rotationOffsetRef.current !== 0) {
      rotateSelection(rotationOffsetRef.current)
    }
    // Commit resize
    if (isResizing && resizeLiveRef.current.w > 0 && selection.type === 'furniture' && selection.ids.length === 1) {
      const live = resizeLiveRef.current
      // Only commit if there was a meaningful change
      if (Math.abs(live.dx) > 0.1 || Math.abs(live.dy) > 0.1 ||
          Math.abs(live.w - (resizeOriginalRef.current?.w ?? 0)) > 0.1 ||
          Math.abs(live.h - (resizeOriginalRef.current?.h ?? 0)) > 0.1) {
        resizeFurniture(selection.ids[0], live.w, live.h, live.dx, live.dy)
      }
    }
    dragOffsetRef.current = { x: 0, y: 0 }
    rotationOffsetRef.current = 0
    resizeLiveRef.current = { w: 0, h: 0, dx: 0, dy: 0 }
    resizeAnchorRef.current = null
    resizeOriginalRef.current = null
    resizeStartWorldRef.current = null
    setIsDragging(false)
    setIsRotating(false)
    setIsResizing(false)
    setIsPanning(false)
    dragStart.current = null
    dragLast.current = null
    needsRedraw.current = true
  }

  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const { x, y } = (() => {
      const rect = (e.target as HTMLCanvasElement).getBoundingClientRect()
      return { x: e.clientX - rect.left, y: e.clientY - rect.top }
    })()
    const world = screenToWorld(x, y)
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
    const newZoom = clamp(viewportRef.current.zoom * factor, 0.08, 6)
    setViewport({
      zoom: newZoom,
      offsetX: x - world.x * newZoom,
      offsetY: y - world.y * newZoom,
    })
  }

  // ───── Keyboard ─────
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // Skip if typing in an input
      const tag = (e.target as HTMLElement)?.tagName
      if (e.defaultPrevented || document.querySelector('[aria-modal=true],dialog[open]')) return
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) return

      if (e.code === 'Space' && tag !== 'BUTTON') spaceDown.current = true
      if (e.key === 'Escape') {
        if (tool==='select') setSelection({type:null,ids:[]})
        setTerraceStart(null)
        chain.current=[]
        setWallStart(null)
        setMeasureStart(null)
        setMeasureEnd(null)
        setTool('select')
      }
      // Rotation: R = +15°, Shift+R = -15°, Cmd/Ctrl+R is browser-reload, leave alone
      if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (selection.type === 'device' || selection.type === 'furniture') {
          e.preventDefault()
          rotateSelection(e.shiftKey ? -15 : 15)
        }
      }
      // Delete / Backspace
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection.type) {
        e.preventDefault()
        deleteSelection()
      }
      // Arrow keys: nudge by 1cm (or 10cm with Shift)
      if (selection.type && (selection.type === 'device' || selection.type === 'furniture' || selection.type === 'label')) {
        const step = e.shiftKey ? 10 : 1
        if (e.key === 'ArrowLeft')  { e.preventDefault(); moveSelection(-step, 0) }
        if (e.key === 'ArrowRight') { e.preventDefault(); moveSelection(step, 0) }
        if (e.key === 'ArrowUp')    { e.preventDefault(); moveSelection(0, -step) }
        if (e.key === 'ArrowDown')  { e.preventDefault(); moveSelection(0, step) }
      }
    }
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') spaceDown.current = false }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [tool, setSelection, setTool, selection.type, rotateSelection, deleteSelection, moveSelection])

  // ───── Initial zoom-to-fit ─────
  // Re-fits whenever the active floor or canvas size changes.
  // We track the last-fit signature so we don't fight the user after they zoom.
  const lastFitKey = useRef<string>('')
  useEffect(() => {
    if (!floor || !size.w || !size.h) return
    const key = `${atelier?"studio:":""}${doc?.id}:${floor.id}:${Math.round(size.w)}x${Math.round(size.h)}`
    if (lastFitKey.current === key) return
    lastFitKey.current = key
    const saved=atelier && sessionStorage.getItem('omega.viewport.'+key)
    if(saved){
      try {const v=JSON.parse(saved);if(Number.isFinite(v.zoom)&&v.zoom>0&&Number.isFinite(v.offsetX)&&Number.isFinite(v.offsetY)){setViewport(v);return}} catch { /* fit below */ }
    }
    fitToView(size.w, size.h, fitPadding, fitInsets)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, floor?.id, size.w, size.h])

  useEffect(()=>{
    if(atelier && lastFitKey.current){
      const key=lastFitKey.current
      const t=setTimeout(()=>sessionStorage.setItem('omega.viewport.'+key,JSON.stringify(viewport)),150)
      return ()=>clearTimeout(t)
    }
  },[atelier,viewport])
  const cursor =
    tool === 'pan' || isPanning ? 'cursor-grab'
    : tool === 'wall' || tool === 'door' || tool === 'window' || tool === 'terrace' || tool === 'room' ? 'cursor-wall'
    : tool === 'device' || tool === 'furniture' || tool === 'label' ? 'cursor-crosshair-gold'
    : isResizing ? 'cursor-nwse-resize'
    : isRotating ? 'cursor-grabbing'
    : isDragging ? 'cursor-grabbing'
    : 'cursor-default'

  useEffect(() => {
    if (tool === 'device' && !hoverDevice) {
      pushToast({ kind: 'info', title: 'Kein Gerät gewählt', description: 'Wähle in der Bibliothek ein Gerät aus.' })
    }
  }, [tool, hoverDevice, pushToast])

  // ───── Touch events (mobile gestures) ─────
  function getMidpoint(a: Touch, b: Touch): Point {
    const rect = canvasRef.current!.getBoundingClientRect()
    return {
      x: (a.clientX + b.clientX) / 2 - rect.left,
      y: (a.clientY + b.clientY) / 2 - rect.top,
    }
  }

  function getTouchDist(a: Touch, b: Touch): number {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      e.preventDefault()
      isPinching.current = true
      const [t1, t2] = [e.touches[0], e.touches[1]]
      touchStartDist.current = getTouchDist(t1, t2)
      touchStartZoom.current = viewportRef.current.zoom
      touchMidpoint.current = getMidpoint(t1, t2)
    }
  }

  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2 && isPinching.current) {
      e.preventDefault()
      const [t1, t2] = [e.touches[0], e.touches[1]]
      const dist = getTouchDist(t1, t2)
      const factor = dist / touchStartDist.current
      const newZoom = clamp(touchStartZoom.current * factor, 0.08, 6)
      const mid = getMidpoint(t1, t2)
      const worldMid = screenToWorld(mid.x, mid.y)
      setViewport({
        zoom: newZoom,
        offsetX: mid.x - worldMid.x * newZoom,
        offsetY: mid.y - worldMid.y * newZoom,
      })
    }
  }

  const onTouchEnd = (e: TouchEvent) => {
    if (e.touches.length < 2) {
      isPinching.current = false
      touchMidpoint.current = null
    }
  }

  // Mausrad und Zwei-Finger-Zoom als native Listener mit { passive: false } (Claude, Runde 8 · P1-9):
  // Reacts onWheel/onTouchMove sind passiv — preventDefault() warf dort hunderte Konsolenwarnungen,
  // und die Seite bzw. der Browser zoomte mit. Die Handler lesen über eine Ref immer den aktuellen Stand.
  const gestureRef = useRef({ onWheel, onTouchStart, onTouchMove, onTouchEnd })
  gestureRef.current = { onWheel, onTouchStart, onTouchMove, onTouchEnd }
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const opts: AddEventListenerOptions = { passive: false }
    const wheel = (e: WheelEvent) => gestureRef.current.onWheel(e)
    const ts = (e: TouchEvent) => gestureRef.current.onTouchStart(e)
    const tm = (e: TouchEvent) => gestureRef.current.onTouchMove(e)
    const te = (e: TouchEvent) => gestureRef.current.onTouchEnd(e)
    c.addEventListener('wheel', wheel, opts)
    c.addEventListener('touchstart', ts, opts)
    c.addEventListener('touchmove', tm, opts)
    c.addEventListener('touchend', te)
    c.addEventListener('touchcancel', te)
    return () => {
      c.removeEventListener('wheel', wheel)
      c.removeEventListener('touchstart', ts)
      c.removeEventListener('touchmove', tm)
      c.removeEventListener('touchend', te)
      c.removeEventListener('touchcancel', te)
    }
  }, [])

  // Clear in-progress wall/measure/terrace when the user picks a different tool.
  useEffect(() => {
    if (tool !== 'wall' && tool !== 'door' && tool !== 'window' && wallStart) setWallStart(null)
    if (tool !== 'terrace' && tool !== 'room' && terraceStart) setTerraceStart(null)
    if (tool !== 'measure' && (measureStart || measureEnd)) {
      setMeasureStart(null); setMeasureEnd(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool])

  // ───── Atelier: Maßketten, Wandlänge direkt am Plan bearbeiten ─────
  // Ersetzt den Dialog „Größe ändern" (Dropdown + Zahlenfeld). Ein Klick auf
  // die Maßzahl einer Wand macht sie zum Eingabefeld; Enter übernimmt, Esc
  // bricht ab. „Maße" in der Werkzeugleiste blendet die Zahlen an allen Wänden
  // ein, sonst erscheint nur die der ausgewählten Wand.
  const editRef = useRef<string | null>(null)
  editRef.current = editWall
  function commitWall(id: string, lenCm: number) {
    if (editRef.current !== id) return
    const cm = parseLen(editVal)
    if (cm === null) { setEditErr(true); return }
    editRef.current = null
    if (Math.abs(cm - lenCm) >= 0.05) {
      updateDoc((d) => { const f = d.floors.find((x) => x.id === d.activeFloorId); if (f) setWallLength(f, id, cm) })
    }
    setEditWall(null); setEditErr(false)
  }
  function startEdit(id: string, lenCm: number) {
    setSelection({ type: 'wall', ids: [id] })
    setEditWall(id); setEditErr(false)
    setEditVal(unit === 'cm' ? String(Math.round(lenCm)) : (lenCm / 100).toLocaleString('de', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  }
  const dimChips = (() => {
    if (!atelier || !floor || !floor.layers.walls) return null
    const selWall = selection.type === 'wall' && selection.ids.length === 1 ? selection.ids[0] : null
    const shown = floor.walls.filter((w) => dimensions || w.id === selWall || w.id === editWall)
    if (!shown.length) return null
    const z = viewport.zoom
    const centre = worldToScreen({ x: floor.extent.width / 2, y: floor.extent.height / 2 })
    return (
      <div className="at-dims">
        {shown.map((w) => {
          const lenCm = wallLengthCm(w)
          const a = worldToScreen(w.a), b = worldToScreen(w.b)
          const L = Math.hypot(b.x - a.x, b.y - a.y)
          const editing = editWall === w.id
          // Zu kurze Wände bekommen im Übersichtsmodus keine Zahl (würde sich überlagern).
          if (!editing && w.id !== selWall && L < 44) return null
          let nx = -(b.y - a.y) / (L || 1), ny = (b.x - a.x) / (L || 1)
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
          // Außenseite: weg vom Planmittelpunkt — bei Außenwänden also außen.
          if (nx * (mx - centre.x) + ny * (my - centre.y) < 0) { nx = -nx; ny = -ny }
          const off = Math.max(15, (w.thickness * z) / 2 + 13)
          let deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
          if (deg > 90) deg -= 180
          if (deg < -90) deg += 180
          const style = { left: mx + nx * off, top: my + ny * off, transform: `translate(-50%,-50%) rotate(${editing ? 0 : deg}deg)` }
          return editing ? (
            <form key={w.id} className={'at-dim edit' + (editErr ? ' error' : '')} style={style} onSubmit={(e) => { e.preventDefault(); commitWall(w.id, lenCm) }}>
              <input
                autoFocus
                aria-label={unit === 'cm' ? 'Wandlänge in Zentimetern' : 'Wandlänge in Metern'}
                aria-invalid={editErr}
                inputMode="decimal"
                value={editVal}
                title={editErr ? (unit === 'cm' ? 'Bitte eine Länge zwischen 5 und 10 000 cm eingeben' : 'Bitte eine Länge zwischen 0,05 und 100 m eingeben') : 'Enter übernimmt, Esc bricht ab'}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => { setEditVal(e.target.value); setEditErr(false) }}
                onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); editRef.current = null; setEditWall(null); setEditErr(false) } }}
                onBlur={() => { if (parseLen(editVal) !== null) commitWall(w.id, lenCm); else if (editRef.current === w.id) { editRef.current = null; setEditWall(null); setEditErr(false) } }}
              />
              <span aria-hidden="true">{unit}</span>
            </form>
          ) : (
            <button
              key={w.id}
              type="button"
              className={'at-dim' + (w.id === selWall ? ' on' : '')}
              style={style}
              title="Länge ändern"
              aria-label={`Wand ${lenText(lenCm)}, Länge ändern`}
              onClick={() => startEdit(w.id, lenCm)}
            >{lenText(lenCm)}</button>
          )
        })}
      </div>
    )
  })()

  // Filter cursors: same floor only, drop expired ones (>10s without update)
  const liveCursors = useMemo(() => {
    if (!cursors || !floor) return [] as RemoteCursor[]
    const now = Date.now()
    return Object.values(cursors).filter(
      (c) => c.floorId === floor.id && now - c.ts < 10000,
    )
  }, [cursors, floor])

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden">
      {underlay && <div className="absolute inset-0 pointer-events-none" aria-hidden="true">{underlay}</div>}
      <canvas
        ref={canvasRef}
        data-editor-canvas="true"
        tabIndex={0} aria-label="Grundriss bearbeiten. Mit den Pfeiltasten verschieben, mit R drehen, mit Escape abwählen."
        onKeyDown={e=>{
          if((e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey))&&selection.ids.length===1&&(selection.type==='device'||selection.type==='furniture')){
            e.preventDefault()
            setCtxMenu({type:selection.type,id:selection.ids[0],x:innerWidth/2-106,y:innerHeight/2-101})
          }
        }}
        className={`absolute inset-0 ${cursor}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{ touchAction: 'none' }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(LIBRARY_DND)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
        onDrop={(e) => {
          // Bibliothek → Plan: Möbel/Gerät an der Ablagestelle einsetzen und auswählen (Claude, Runde 8).
          const data = e.dataTransfer.getData(LIBRARY_DND)
          if (!data || !floor) return
          e.preventDefault()
          const rect = e.currentTarget.getBoundingClientRect()
          const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top)
          const [kind, id, roomName] = data.split(':')
          if (kind === 'room') {
            // Raumvorlage „room:<b>x<t>:<Name>" mittig an der Ablagestelle, auf 10 cm gerundet.
            const [rw, rd] = id.split('x').map(Number)
            const cx0 = Math.round((world.x - rw / 2) / 10) * 10, cy0 = Math.round((world.y - rd / 2) / 10) * 10
            const rid = addRectRoom({ x: cx0, y: cy0 }, { x: cx0 + rw, y: cy0 + rd }, roomName)
            if (rid) setSelection({ type: 'room', ids: [rid] })
          } else if (kind === 'furniture') {
            const fid = addFurniture(id, snapWorld(world), FURN_MAP[id]?.size)
            setSelection({ type: 'furniture', ids: [fid] })
          } else if (kind === 'device') {
            const wallSnapped = snapToWall(world)
            const did = addDevice(id, wallSnapped.x !== world.x || wallSnapped.y !== world.y ? wallSnapped : snapWorld(world))
            setSelection({ type: 'device', ids: [did] })
          }
          onLibraryDrop?.(kind)
          setTool('select')
          cinematicReact(e.clientX, e.clientY, 'place')
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!floor) return
          const rect = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - rect.left
          const y = e.clientY - rect.top
          const world = screenToWorld(x, y)
          const hit = hitTest(world)
          if (hit && hit.type !== 'label' && hit.type !== 'room') {
            setSelection({ type: hit.type, ids: [hit.id] })
            setCtxMenu({ x: e.clientX, y: e.clientY, type: hit.type, id: hit.id })
          } else {
            setCtxMenu(null)
          }
        }}
      />
      {dimChips}
      {labelDraft && (
        <form
          className="at-dim edit at-label-draft"
          style={{ left: labelDraft.x, top: labelDraft.y, transform: 'translate(-50%,-50%)' }}
          onSubmit={(e) => { e.preventDefault(); const t = labelDraft.text.trim(); if (t) addLabel(labelDraft.world, t); setLabelDraft(null); setTool('select') }}
        >
          <input
            autoFocus
            aria-label="Beschriftung"
            placeholder="Text eingeben, Enter"
            value={labelDraft.text}
            onChange={(e) => setLabelDraft({ ...labelDraft, text: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setLabelDraft(null) } }}
            onBlur={() => { const t = labelDraft.text.trim(); if (t) addLabel(labelDraft.world, t); setLabelDraft(null) }}
          />
        </form>
      )}
      {ctxMenu&&<ObjectMenu x={ctxMenu.x} y={ctxMenu.y}
        name={ctxMenu.type==='furniture'?FURN_MAP[floor?.furniture.find(f=>f.id===ctxMenu.id)?.furnitureId??'']?.name:
          ctxMenu.type==='device'?DEVICE_MAP[floor?.devices.find(d=>d.id===ctxMenu.id)?.deviceId??'']?.name:'Wand'}
        toggleLock={ctxMenu.type==='furniture'?()=>updateDoc(d=>{
          const piece=d.floors.find(f=>f.id===d.activeFloorId)?.furniture.find(f=>f.id===ctxMenu.id)
          if(piece)piece.locked=!piece.locked
        }):undefined}
        wall={ctxMenu.type==='wall'} locked={!!floor?.furniture.find(f=>f.id===ctxMenu.id)?.locked}
        close={()=>{setCtxMenu(null);canvasRef.current?.focus({preventScroll:true})}}
        rotate={rotateSelection} remove={deleteSelection}/>}
      {/* Live cursors overlay (DOM, so we can label and color them cleanly) */}
      {liveCursors.length > 0 && (
        <div className="pointer-events-none absolute inset-0">
          {liveCursors.map((c) => {
            const sp = worldToScreen({ x: c.x, y: c.y })
            // Cull off-screen
            if (sp.x < -40 || sp.y < -40 || sp.x > size.w + 40 || sp.y > size.h + 40) return null
            return (
              <div
                key={c.userId}
                className="absolute transition-transform duration-75"
                style={{
                  transform: `translate(${sp.x}px, ${sp.y}px)`,
                  willChange: 'transform',
                }}
              >
                {/* Pointer triangle */}
                <svg width="14" height="14" viewBox="0 0 14 14" style={{ display: 'block' }}>
                  <path d="M0 0 L0 11 L3.5 8 L5.5 13 L7.5 12 L5.5 7 L11 7 Z" fill={c.color} stroke="rgba(0,0,0,0.4)" strokeWidth="0.5" />
                </svg>
                {/* Name pill with tool indicator */}
                <div
                  className="ml-3 -mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-white whitespace-nowrap shadow"
                  style={{ background: c.color }}
                >
                  {c.name}
                  {c.tool && c.tool !== 'select' && (
                    <span className="opacity-75 italic">· {toolLabel(c.tool)}</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Short German label for a Tool, shown in remote-cursor pills. */
function toolLabel(t: Tool): string {
  switch (t) {
    case 'wall':      return 'Wand'
    case 'device':    return 'Gerät'
    case 'furniture': return 'Möbel'
    case 'label':     return 'Text'
    case 'measure':   return 'Messen'
    case 'pan':       return 'Verschieben'
    case 'room':      return 'Raum'
    default:          return t
  }
}


function ObjectMenu({x,y,wall,locked,close,rotate,remove,toggleLock,name}:{
  name?:string;toggleLock?:()=>void
  x:number;y:number;wall:boolean;locked:boolean;close:()=>void;rotate:(deg:number)=>void;remove:()=>void
}){
  const menu=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=menu.current!
    el.showModal()
    const fit=()=>{
      el.style.left=Math.max(8,Math.min(x,innerWidth-el.offsetWidth-8))+'px'
      el.style.top=Math.max(8,Math.min(y,innerHeight-el.offsetHeight-8))+'px'
    }
    fit()
    window.addEventListener('resize',fit)
    return ()=>{window.removeEventListener('resize',fit);el.close()}
  },[x,y])
  return <dialog className="draw-context" ref={menu} aria-label="Objekt bearbeiten"
    onCancel={close} onClick={e=>{if(e.target===menu.current)close()}} onContextMenu={e=>{e.preventDefault();close()}}>
    <strong>{name||'Objekt'}</strong>
    {toggleLock&&<button onClick={()=>{toggleLock();close()}}>{locked?'Position freigeben':'Hier fixieren'}</button>}
    {!wall&&([15,-15,90] as const).map((a,i)=><button disabled={locked} key={a} onClick={()=>{rotate(a);close()}}>
      Drehen {a>0?'+':''}{a}°<kbd>{['R','⇧R',''][i]}</kbd>
    </button>)}
    <button onClick={()=>{remove();close()}}>Löschen<kbd>⌫</kbd></button>
  </dialog>
}
