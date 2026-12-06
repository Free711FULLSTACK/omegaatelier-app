/**
 * HouseFacade.tsx — die Außenhülle „wie im echten Leben" (Claude, Runde 9).
 *
 * Vorher legte `HouseShell` einen zweigeschossigen Klinkerkasten mit Satteldach
 * um die Bounding-Box des Plans — mit Fenstern im Raster, die nichts mit den
 * Fenstern des Plans zu tun hatten. Ein Bungalow sah so aus wie ein
 * Mehrfamilienhaus, und von innen blickte man durch jedes Fenster auf Klinker.
 *
 * Jetzt entsteht die Hülle aus den **echten Außenwänden** des Plans:
 *  · Außenwand = Wand, auf deren einer Seite ein Innenraum liegt und auf der
 *    anderen nicht (Stichprobe neben der Wandmitte).
 *  · Fassadenschicht (Putz 4 cm, Holz 5 cm, Klinker/Stein 10 cm) mit
 *    Aussparungen exakt über den Öffnungen von Wall3D — gleiche Ecken-
 *    Verlängerung, gleiche Öffnungsmaße —, dunkler Sockel (30 cm, 1 cm
 *    zurückgesetzt), Kopfband bis zur Attika bzw. Traufe.
 *  · Fenster: Rahmen in Anthrazit (RAL 7016) bündig in der Leibung, Pfosten
 *    bei breiten Elementen, spiegelndes Außenglas, Alu-Fensterbank.
 *  · Haustür: Aluminium-Türblatt mit Stoßgriff und Glasstreifen, Podest,
 *    Vordach, Wandleuchte (nachts an).
 *  · Dach: Flachdach mit Attika, Blechabdeckung, Kiesbett und
 *    Photovoltaik — oder Sattel-/Walmdach aus dem Bau-Studio.
 *  · Geschosse = Etagen ab der aktiven (Bungalow: eines). Obergeschosse
 *    bekommen dieselben Fensterachsen, Türen werden dort zu Fenstern.
 *  · Garten: Kiesstreifen ums Haus, Terrasse vor bodentiefen Fenstern,
 *    Zugangsweg mit geschnittenen Hecken und zwei Buchskugeln.
 *
 * Alle Teile sind Quader mit UVs in Metern (`mBox`) — eine Texturwiederholung
 * gilt für alle Stücke, das Putzkorn bzw. der Klinkerverband läuft über die
 * Aussparungen durch. `Static` fasst je Material zu einem Draw-Call zusammen.
 */
import { useEffect, useMemo } from 'react'
import type { ReactNode } from 'react'
import * as THREE from 'three'
import type { Point, Room, Wall } from '@/types'
import type { DayPhase } from '@/lib/environment'
import { facadeHints, roofHints, type HouseStyle } from '@/lib/houseStyle'
import {
  brickTextures, boardTextures, roofTextures, paverTextures, plasterTextures, gravelTextures, hedgeTextures, lawnTextures,
} from '@/lib/proceduralTextures'
import { Static } from './Static'

const M = (cm: number) => cm / 100

function inPoly(p: Point, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Wie `cornerExtensionsFor` in ThreeDView — Wall3D zentriert die Öffnung auf
 *  der verlängerten Wand; die Fassade muss dieselbe Mitte treffen. */
function wall3dExt(w: Wall, all: Wall[]): { a: number; b: number } {
  const SNAP = 6
  let a = 0, b = 0
  for (const o of all) {
    if (o.id === w.id) continue
    if (Math.hypot(w.a.x - o.a.x, w.a.y - o.a.y) < SNAP || Math.hypot(w.a.x - o.b.x, w.a.y - o.b.y) < SNAP) a = Math.max(a, o.thickness / 2)
    if (Math.hypot(w.b.x - o.a.x, w.b.y - o.a.y) < SNAP || Math.hypot(w.b.x - o.b.x, w.b.y - o.b.y) < SNAP) b = Math.max(b, o.thickness / 2)
  }
  return { a, b }
}

/** Quader mit UVs in Metern (Lage im Wandsystem eingerechnet). */
function mBox(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) + x, py = pos.getY(i) + y, pz = pos.getZ(i) + z
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i)
    if (Math.abs(nz) >= Math.abs(nx) && Math.abs(nz) >= Math.abs(ny)) uv.setXY(i, nz > 0 ? px : -px, py)
    else if (Math.abs(nx) >= Math.abs(ny)) uv.setXY(i, nx > 0 ? -pz : pz, py)
    else uv.setXY(i, px, pz)
  }
  uv.needsUpdate = true
  return g
}

interface ExtWall {
  w: Wall; i: number
  /** Richtung a→b im Plan. */ ux: number; uy: number
  /** Außennormale im Plan. */ ox: number; oy: number
  /** +1: lokale +z zeigt nach außen. */ sign: 1 | -1
  len: number; t: number
  mx: number; my: number; angle: number
}
interface Hole { x0: number; x1: number; y0: number; y1: number; door: boolean; k: number }

export interface HouseFacadeProps {
  rooms: Room[]; walls: Wall[]; storeys?: number; phase: DayPhase; daylightScale: number; style: HouseStyle
  /** Kiesstreifen, Terrasse, Weg und Hecken (nicht in der echten Stadt). */
  garden?: boolean
}

export function HouseFacade({ rooms, walls, storeys = 1, phase, daylightScale, style, garden = true }: HouseFacadeProps) {
  const built = useMemo(() => {
    const indoor = rooms.filter((r) => (r.zoneType ?? 'indoor') !== 'outdoor' && r.polygon.length >= 3)
    if (!indoor.length) return null
    const inside = (p: Point) => indoor.some((r) => inPoly(p, r.polygon))
    const hasTerrace = rooms.some((r) => r.zoneType === 'outdoor' && r.polygon.length >= 3)
    const lit = phase === 'night' || phase === 'dusk' || phase === 'goldenHour'
    const K = daylightScale
    const dimc = (c: string | THREE.Color, f = 1) => '#' + new THREE.Color(c).multiplyScalar(K * f).getHexString()

    // ── Maße (m) ──
    const H = 2.5, SLAB = 0.3, STOREY = H + SLAB
    const nSt = Math.max(1, Math.min(4, Math.round(storeys)))
    const rh = roofHints(style.roof)
    const top = (nSt - 1) * STOREY + H
    const eaves = rh.flat ? top + SLAB + 0.24 : top + 0.26
    const GROUND = -0.13, PLINTH = 0.3
    const fh = facadeHints(style.facade)
    const cd = style.facade === 'plaster' ? 0.04 : style.facade === 'board' ? 0.05 : 0.1

    // ── Materialien ──
    const texs: THREE.Texture[] = []
    const mats: THREE.Material[] = []
    const geos: THREE.BufferGeometry[] = []
    const tex = (t: THREE.Texture, rx: number, ry: number) => { const c = t.clone(); c.needsUpdate = true; c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); texs.push(c); return c }
    const std = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); mats.push(m); return m }
    const surf = style.facade === 'plaster' ? plasterTextures() : fh.map === 'board' ? boardTextures() : brickTextures()
    // Kachelmaß der Vorlagen: Putz 1 m, Klinker 4 Steine × 13 Schichten (≈ 1,0 × 0,81 m), Holz 6 Bretter (0,84 m).
    const [tw, th] = style.facade === 'plaster' ? [1.0, 1.0] : fh.map === 'board' ? [0.84, 1.2] : [1.0, 0.81]
    const facadeMat = std({ color: dimc(style.facadeTint), roughness: fh.roughness, metalness: 0 })
    facadeMat.map = tex(surf.map, 1 / tw, 1 / th)
    facadeMat.normalMap = tex(surf.normal, 1 / tw, 1 / th)
    facadeMat.normalScale.set(style.facade === 'plaster' ? 0.55 : 1, style.facade === 'plaster' ? 0.55 : 1)
    facadeMat.roughnessMap = tex(surf.roughness, 1 / tw, 1 / th)
    const pl = plasterTextures()
    const plinthMat = std({ color: dimc('#5d5e61'), roughness: 0.9 })
    plinthMat.map = tex(pl.map, 1, 1); plinthMat.normalMap = tex(pl.normal, 1, 1); plinthMat.normalScale.set(0.7, 0.7)
    const frameMat = std({ color: dimc('#2c3034'), roughness: 0.42, metalness: 0.35 })
    const metalDark = std({ color: dimc(new THREE.Color(style.roofTint).multiplyScalar(0.42)), roughness: 0.38, metalness: 0.55 })
    const steel = std({ color: dimc('#c9ccd0'), roughness: 0.22, metalness: 0.9 })
    // Dachentwässerung: Zink beim Klinkerhaus, sonst Anthrazit wie die Fenster.
    const pipeMat = style.facade === 'klinker' || style.facade === 'stone' ? std({ color: dimc('#9a9ea3'), roughness: 0.35, metalness: 0.75 }) : frameMat
    const gv = gravelTextures()
    const gravelMat = std({ color: dimc('#d2cdc3'), roughness: 0.95 })
    gravelMat.map = tex(gv.map, 1.4, 1.4); gravelMat.normalMap = tex(gv.normal, 1.4, 1.4); gravelMat.roughnessMap = tex(gv.roughness, 1.4, 1.4)
    const roofGravel = std({ color: dimc('#bdb8ae'), roughness: 0.97 })
    roofGravel.map = tex(gv.map, 0.9, 0.9); roofGravel.normalMap = tex(gv.normal, 0.9, 0.9)
    const pv = paverTextures()
    const slabMat = std({ color: dimc('#e4dfd6'), roughness: 0.8 })
    slabMat.map = tex(pv.map, 1 / 2.4, 1 / 2.4); slabMat.normalMap = tex(pv.normal, 1 / 2.4, 1 / 2.4); slabMat.roughnessMap = tex(pv.roughness, 1 / 2.4, 1 / 2.4)
    const pathMat = std({ color: dimc('#c7c0b4'), roughness: 0.85 })
    pathMat.map = tex(pv.map, 1 / 0.9, 1 / 0.9); pathMat.normalMap = tex(pv.normal, 1 / 0.9, 1 / 0.9)
    const hz = hedgeTextures()
    const hedgeMat = std({ color: dimc('#c4d6b2'), roughness: 0.9 })
    hedgeMat.map = tex(hz.map, 2, 2); hedgeMat.normalMap = tex(hz.normal, 2, 2); hedgeMat.roughnessMap = tex(hz.roughness, 2, 2)
    // Satiniertes Glas (Lichtausschnitt der Haustür): hell, matt-spiegelnd.
    const satin = std({ color: dimc('#c9d0d6'), roughness: 0.32, metalness: 0, emissive: new THREE.Color(lit ? '#ffd9a8' : '#000000'), emissiveIntensity: lit ? 0.6 : 0 })
    const pvMat = std({ color: dimc('#1a2230'), roughness: 0.18, metalness: 0.25 })
    const lampMat = std({ color: lit ? '#fff3dc' : dimc('#d9d6cf'), emissive: new THREE.Color(lit ? '#ffcf8a' : '#000000'), emissiveIntensity: lit ? 2.4 : 0, roughness: 0.4 })
    // Außenglas: Dielektrikum (metalness 0), spiegelt die Umgebung; tagsüber dunkel
    // mit durchscheinendem Innenraum, abends warm durchleuchtet.
    const glassOut = new THREE.MeshPhysicalMaterial({
      color: lit ? '#4a3c28' : '#1b232d', roughness: 0.04, metalness: 0, envMapIntensity: lit ? 0.8 : 1.9,
      transparent: true, opacity: lit ? 0.32 : 0.7, depthWrite: false,
      // Runde 15 (Referenz „Homesync“): Nachts leuchten die Fenster deutlich warm von innen.
      // Dämmerung bleibt zurückhaltend, damit der Innenraum durchscheint.
      emissive: new THREE.Color(lit ? '#ffbf73' : '#000000'), emissiveIntensity: phase === 'night' ? 0.34 : lit ? 0.16 : 0,
    })
    mats.push(glassOut)
    // Obergeschosse haben kein Inneres → undurchsichtiges, spiegelndes Glas.
    const glassBlind = new THREE.MeshPhysicalMaterial({ color: lit ? '#6b5236' : '#2a3642', roughness: 0.04, metalness: 0, envMapIntensity: 2.3, emissive: new THREE.Color(lit ? (phase === 'night' ? '#e6a95a' : '#d08a3c') : '#000000'), emissiveIntensity: phase === 'night' ? 0.85 : lit ? 0.35 : 0 })
    mats.push(glassBlind)

    // ── Außenwände finden ──
    const ext: ExtWall[] = []
    walls.forEach((w, i) => {
      const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, len = Math.hypot(dx, dy)
      if (len < 2) return
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux
      const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2
      const off = w.thickness / 2 + 25
      const plus = inside({ x: mx + nx * off, y: my + ny * off })
      const minus = inside({ x: mx - nx * off, y: my - ny * off })
      if (plus === minus) return
      const sign: 1 | -1 = plus ? -1 : 1
      ext.push({ w, i, ux, uy, ox: nx * sign, oy: ny * sign, sign, len: M(len), t: M(w.thickness), mx: M(mx), my: M(my), angle: Math.atan2(dy, dx) })
    })
    if (!ext.length) return null

    /** Verlängerung eines Bandes [z0, z1] (Abstand nach außen) an einem Wandende. */
    const endExt = (e: ExtWall, atB: boolean, z0: number, z1: number): number => {
      const P = atB ? e.w.b : e.w.a
      const ax = atB ? -e.ux : e.ux, ay = atB ? -e.uy : e.uy
      let other: { o: ExtWall; dx: number; dy: number } | null = null
      for (const o of ext) {
        if (o === e) continue
        const nA = Math.hypot(o.w.a.x - P.x, o.w.a.y - P.y) < 4, nB = Math.hypot(o.w.b.x - P.x, o.w.b.y - P.y) < 4
        if (!nA && !nB) continue
        const dx = nA ? o.ux : -o.ux, dy = nA ? o.uy : -o.uy
        if (Math.abs(ax * dy - ay * dx) < 0.08) return 0           // gerade Fortsetzung
        other = { o, dx, dy }
      }
      if (!other) return z1
      const convex = other.dx * e.ox + other.dy * e.oy < 0
      const ae = Math.abs(e.ux), ao = Math.abs(other.o.ux)
      const primary = ae > ao + 1e-3 || (Math.abs(ae - ao) <= 1e-3 && e.i < other.o.i)
      return convex ? (primary ? z1 : z0) : (primary ? -z0 : -z1)
    }

    const longest = new Set([...ext].sort((a, b) => b.len - a.len).slice(0, 2))
    const nodes: ReactNode[] = []
    const terraces: Array<{ e: ExtWall; x0: number; x1: number }> = []
    let entrance: { e: ExtWall; x: number } | null = null

    for (const e of ext) {
      const out: ReactNode[] = []
      const t = e.t
      let n = 0
      const box = (mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cast = true) => {
        if (x1 - x0 < 0.004 || y1 - y0 < 0.004 || z1 - z0 < 0.002) return
        const xc = (x0 + x1) / 2, yc = (y0 + y1) / 2, zc = e.sign * (z0 + z1) / 2
        const g = mBox(x1 - x0, y1 - y0, z1 - z0, xc, yc, zc); geos.push(g)
        out.push(<mesh key={n++} geometry={g} material={mat} position={[xc, yc, zc]} castShadow={cast} receiveShadow />)
      }

      // Öffnung (Wall3D-Maße) je Geschoss
      const holes: Hole[] = []
      const sub = e.w.subtype
      if (sub === 'window' || sub === 'door') {
        const we = wall3dExt(e.w, walls)
        const lenExt = e.len * 100 + we.a + we.b
        const isDoor = sub === 'door'
        const ow = M(Math.min(e.w.openingWidth ?? (isDoor ? 90 : 120), Math.max(20, lenExt - 20)))
        const oc = M((we.b - we.a) / 2)
        for (let k = 0; k < nSt; k++) {
          const yk = k * STOREY
          if (isDoor && k === 0) holes.push({ x0: oc - ow / 2, x1: oc + ow / 2, y0: 0, y1: ow >= 1.4 ? M(e.w.openingHeight ?? 210) : 2.0, door: true, k })
          else if (isDoor) holes.push({ x0: oc - ow / 2, x1: oc + ow / 2, y0: yk + 0.9, y1: yk + 2.2, door: false, k })
          else {
            const s = M(e.w.openingSill ?? 90), h = M(e.w.openingHeight ?? 100)
            holes.push({ x0: oc - ow / 2, x1: oc + ow / 2, y0: yk + s, y1: yk + Math.min(H - 0.05, s + h), door: false, k })
          }
        }
      }

      const band = (mat: THREE.Material, z0: number, z1: number, y0: number, y1: number, hs: Hole[], cast = true) => {
        if (y1 - y0 < 0.004) return
        const xa = -e.len / 2 - endExt(e, false, z0, z1), xb = e.len / 2 + endExt(e, true, z0, z1)
        const live = hs.filter((h) => h.y1 > y0 && h.y0 < y1)
        if (!live.length) { box(mat, xa, xb, y0, y1, z0, z1, cast); return }
        const hx0 = Math.max(xa, live[0].x0), hx1 = Math.min(xb, live[0].x1)
        box(mat, xa, hx0, y0, y1, z0, z1, cast)
        box(mat, hx1, xb, y0, y1, z0, z1, cast)
        let cur = y0
        for (const h of [...live].sort((p, q) => p.y0 - q.y0)) {
          const a = Math.max(y0, h.y0), b = Math.min(y1, h.y1)
          if (a > cur) box(mat, hx0, hx1, cur, a, z0, z1, cast)
          cur = Math.max(cur, b)
        }
        if (y1 > cur) box(mat, hx0, hx1, cur, y1, z0, z1, cast)
      }

      band(plinthMat, t / 2, t / 2 + cd - 0.012, GROUND - 0.03, PLINTH, holes)
      band(facadeMat, t / 2, t / 2 + cd, PLINTH, top, holes)
      if (top > H + 0.01) band(facadeMat, -t / 2, t / 2, H, top, holes.filter((h) => h.k >= 1))
      band(facadeMat, -t / 2, t / 2 + cd, top, eaves, [])
      if (rh.flat) band(metalDark, -t / 2 - 0.03, t / 2 + cd + 0.035, eaves, eaves + 0.045, [])
      if (garden) band(gravelMat, t / 2 + cd, t / 2 + cd + 0.42, GROUND - 0.02, GROUND + 0.012, [], false)
      // Fallrohre + Speier (nur Flachdach; Steildach: an der Rinne, s. u.) an den Enden der zwei längsten Wände
      if (rh.flat && longest.has(e)) {
        for (const sx of [-1, 1]) {
          const px = sx * (e.len / 2 - 0.32), zp = e.sign * (t / 2 + cd + 0.07)
          out.push(<mesh key={n++} position={[px, (GROUND + eaves - 0.12) / 2, zp]} material={pipeMat} castShadow><cylinderGeometry args={[0.045, 0.045, eaves - 0.12 - GROUND, 12]} /></mesh>)
          box(pipeMat, px - 0.06, px + 0.06, eaves - 0.2, eaves - 0.1, t / 2 + cd, t / 2 + cd + 0.12)
        }
      }

      // Fenster, Türen
      // Rahmen bis vor die Wall3D-Laibungsbretter (0,525·t bzw. Türzarge 0,55·t), sonst blitzt Weiß durch.
      const P = 0.065, fz0 = t / 2 - 0.07, fz1 = t * 0.56 + 0.004
      for (const h of holes) {
        const { x0, x1, y0, y1 } = h
        box(frameMat, x0, x1, y1 - P, y1, fz0, fz1)
        box(frameMat, x0, x0 + P, y0, y1 - P, fz0, fz1)
        box(frameMat, x1 - P, x1, y0, y1 - P, fz0, fz1)
        // Breite Türen (≥ 1,4 m) sind Terrassen-/Schiebetüren: verglast wie ein bodentiefes Fenster.
        const wide = h.door && x1 - x0 >= 1.4
        if (wide) {
          const ow = x1 - x0, nm = ow > 2.6 ? 2 : 1
          for (let m = 1; m <= nm; m++) { const xm = x0 + (ow * m) / (nm + 1); box(frameMat, xm - 0.035, xm + 0.035, y0, y1 - P, fz0, fz1) }
          box(frameMat, x0 + P, x1 - P, y0, y0 + 0.05, fz0, fz1)
          box(glassOut, x0 + P, x1 - P, y0 + 0.05, y1 - P, t / 2 - 0.04, t / 2 - 0.032, false)
          if (h.k === 0 && garden && !hasTerrace) terraces.push({ e, x0, x1 })
        } else if (!h.door) {
          box(frameMat, x0 + P, x1 - P, y0, y0 + P, fz0, fz1)
          const ow = x1 - x0, nm = ow > 2.4 ? 2 : ow > 1.25 ? 1 : 0
          for (let m = 1; m <= nm; m++) { const xm = x0 + (ow * m) / (nm + 1); box(frameMat, xm - 0.03, xm + 0.03, y0 + P, y1 - P, fz0, fz1) }
          // Kämpfer bei hohen Elementen (Oberlicht)
          if (y1 - y0 > 2.05) box(frameMat, x0 + P, x1 - P, y1 - 0.42, y1 - 0.42 + 0.055, fz0, fz1)
          box(h.k >= 1 ? glassBlind : glassOut, x0 + P, x1 - P, y0 + P, y1 - P, t / 2 - 0.04, t / 2 - 0.032, false)
          if (y0 - h.k * STOREY > 0.22) box(metalDark, x0 - 0.035, x1 + 0.035, y0 - 0.035, y0 + 0.004, t / 2 - 0.06, t / 2 + cd + 0.045)
          if (h.k === 0 && y0 <= 0.35 && y1 - y0 >= 1.8 && garden && !hasTerrace) terraces.push({ e, x0, x1 })
        } else {
          // Haustür: Aluminium-Blatt, Glasstreifen, Stoßgriff
          box(frameMat, x0 + P, x1 - P, 0, y1 - P, t / 2 - 0.065, t / 2 - 0.02)
          box(satin, x0 + P + 0.16, x0 + P + 0.25, 0.32, y1 - P - 0.32, t / 2 - 0.022, t / 2 - 0.017, false)
          const hx = x1 - P - 0.16
          box(steel, hx - 0.014, hx + 0.014, 0.45, 1.65, t / 2 + 0.03, t / 2 + 0.058)
          box(steel, hx - 0.008, hx + 0.008, 0.62, 0.64, t / 2 - 0.02, t / 2 + 0.03)
          box(steel, hx - 0.008, hx + 0.008, 1.46, 1.48, t / 2 - 0.02, t / 2 + 0.03)
          if (h.k === 0 && !entrance) entrance = { e, x: (x0 + x1) / 2 }
          {
            const zf = t / 2 + cd
            box(slabMat, x0 - 0.45, x1 + 0.45, GROUND - 0.02, -0.004, zf, zf + 1.4)          // Podest
            box(metalDark, x0 - 0.7, x1 + 0.7, 2.36, 2.46, zf, zf + 1.35)                    // Vordach
            box(lampMat, (x0 + x1) / 2 - 0.07, (x0 + x1) / 2 + 0.07, 2.35, 2.362, zf + 0.6, zf + 0.74, false)
            box(frameMat, x1 + 0.3, x1 + 0.4, 1.72, 1.98, zf, zf + 0.09)                    // Wandleuchte
            box(lampMat, x1 + 0.31, x1 + 0.39, 1.7, 1.722, zf + 0.01, zf + 0.08, false)
            if (lit) out.push(<pointLight key={n++} position={[(x0 + x1) / 2, 2.2, e.sign * (zf + 0.7)]} intensity={2.6} distance={6} decay={2} color="#ffcf8a" />)
          }
        }
      }

      nodes.push(<group key={`w-${e.w.id}`} position={[e.mx, 0, e.my]} rotation={[0, -e.angle, 0]}>{out}</group>)
    }

    // ── Garten: Terrasse, Weg, Hecken, Buchskugeln ──
    if (garden) {
      const byWall = new Map<ExtWall, Array<[number, number]>>()
      for (const tr of terraces) {
        const list = byWall.get(tr.e) ?? []
        list.push([tr.x0 - 1.3, tr.x1 + 1.3]); byWall.set(tr.e, list)
      }
      for (const [e, list] of byWall) {
        list.sort((a, b) => a[0] - b[0])
        const merged: Array<[number, number]> = []
        for (const iv of list) { const last = merged[merged.length - 1]; if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]); else merged.push([...iv]) }
        const zf = e.t / 2 + cd, lim = e.len / 2 + e.t / 2 + cd
        const out: ReactNode[] = []
        merged.forEach(([a, b], i) => {
          const x0 = Math.max(-lim, a), x1 = Math.min(lim, b)
          const g = mBox(x1 - x0, GROUND * -1 - 0.025 + 0.02, 3.6, (x0 + x1) / 2, (GROUND - 0.02 - 0.025) / 2, e.sign * (zf + 1.8)); geos.push(g)
          out.push(<mesh key={`t${i}`} geometry={g} material={slabMat} position={[(x0 + x1) / 2, (GROUND - 0.02 - 0.025) / 2, e.sign * (zf + 1.8)]} receiveShadow />)
        })
        nodes.push(<group key={`ter-${e.w.id}`} position={[e.mx, 0, e.my]} rotation={[0, -e.angle, 0]}>{out}</group>)
      }
      const ent = entrance as { e: ExtWall; x: number } | null
      if (ent) {
        const { e, x } = ent
        const zf = e.t / 2 + cd, z0 = zf + 1.4, L = 6.2
        const out: ReactNode[] = []
        const put = (k: string, mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, za: number, zb: number, cast = false) => {
          const xc = (x0 + x1) / 2, yc = (y0 + y1) / 2, zc = e.sign * (za + zb) / 2
          const g = mBox(x1 - x0, y1 - y0, zb - za, xc, yc, zc); geos.push(g)
          out.push(<mesh key={k} geometry={g} material={mat} position={[xc, yc, zc]} castShadow={cast} receiveShadow />)
        }
        put('path', pathMat, x - 0.65, x + 0.65, GROUND - 0.02, GROUND + 0.02, z0, z0 + L)
        put('hl', hedgeMat, x - 1.3, x - 0.8, GROUND, GROUND + 0.62, z0 + 0.6, z0 + L - 0.4, true)
        put('hr', hedgeMat, x + 0.8, x + 1.3, GROUND, GROUND + 0.62, z0 + 0.6, z0 + L - 0.4, true)
        for (const s of [-1, 1]) {
          out.push(
            <mesh key={`kugel${s}`} position={[x + s * 1.05, GROUND + 0.3, e.sign * (zf + 0.45)]} material={hedgeMat} castShadow receiveShadow>
              <sphereGeometry args={[0.32, 22, 16]} />
            </mesh>,
          )
        }
        nodes.push(<group key="entry" position={[e.mx, 0, e.my]} rotation={[0, -e.angle, 0]}>{out}</group>)
      }
    }

    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
    for (const r of indoor) for (const p of r.polygon) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.y); maxZ = Math.max(maxZ, p.y) }

    // ── Rasen ums Haus + zwei Kugelahorne (Vorgarten) ──
    if (garden) {
      const lw = lawnTextures()
      // Nur konstanter Tiefenversatz (kein Steigungsanteil): sonst überdeckt der Rasen
      // bei flachem Blick Kies, Weg und Podest, die wenige Millimeter darüber liegen.
      const lawnMat = std({ color: dimc('#ffffff'), roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 })
      lawnMat.map = tex(lw.map, 0.5, 0.5); lawnMat.normalMap = tex(lw.normal, 0.5, 0.5); lawnMat.roughnessMap = tex(lw.roughness, 0.5, 0.5)
      const mg = 8.5, gx0 = M(minX) - mg, gx1 = M(maxX) + mg, gz0 = M(minZ) - mg, gz1 = M(maxZ) + mg
      // Weicher, leicht unregelmäßiger Rand: der Rasen läuft in die Umgebung aus statt an einer Kante zu enden.
      const ac = document.createElement('canvas'); ac.width = ac.height = 128
      const ax = ac.getContext('2d')!, img = ax.createImageData(128, 128), seed = (n: number) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v) }
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const e = Math.min(x, 127 - x, y, 127 - y) / 127
        const wob = (seed(x * 0.37 + y * 1.13) - 0.5) * 0.03
        const a = Math.max(0, Math.min(1, (e + wob - 0.02) / 0.16))
        const i = (y * 128 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(a * a * (3 - 2 * a) * 255); img.data[i + 3] = 255
      }
      ax.putImageData(img, 0, 0)
      const am = new THREE.CanvasTexture(ac); texs.push(am)
      am.repeat.set(1 / (gx1 - gx0), 1 / (gz1 - gz0)); am.offset.set(-gx0 / (gx1 - gx0), gz1 / (gz1 - gz0))
      lawnMat.alphaMap = am
      const lg = new THREE.PlaneGeometry(gx1 - gx0, gz1 - gz0)
      // UVs in Metern, damit die 2-m-Kachel und die Mähstreifen maßstäblich bleiben
      const uv = lg.attributes.uv, pp = lg.attributes.position
      for (let i = 0; i < uv.count; i++) uv.setXY(i, pp.getX(i) + (gx0 + gx1) / 2, pp.getY(i) - (gz0 + gz1) / 2)
      geos.push(lg)
      nodes.push(<mesh key="lawn" geometry={lg} material={lawnMat} position={[(gx0 + gx1) / 2, GROUND + 0.006, (gz0 + gz1) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow renderOrder={-1} />)
      const bark = std({ color: dimc('#5a5149'), roughness: 0.95 })
      const crownMat = std({ color: dimc('#b9cfa0'), roughness: 0.92 })
      crownMat.map = tex(hz.map, 3, 3); crownMat.normalMap = tex(hz.normal, 3, 3)
      const trees: Array<[number, number]> = [[M(minX) - 2.6, M(maxZ) + 3.4], [M(maxX) + 2.8, M(maxZ) + 2.6]]
      trees.forEach(([x, z], i) => {
        if (inside({ x: x * 100, y: z * 100 })) return
        nodes.push(
          <group key={`baum${i}`} position={[x, GROUND, z]}>
            <mesh position={[0, 1.15, 0]} material={bark} castShadow><cylinderGeometry args={[0.07, 0.09, 2.3, 10]} /></mesh>
            <mesh position={[0, 2.85, 0]} scale={[1, 0.86, 1]} material={crownMat} castShadow receiveShadow><icosahedronGeometry args={[1.25, 3]} /></mesh>
          </group>,
        )
      })
    }

    // ── Dach ──
    const tMax = Math.max(...ext.map((e) => e.t))
    if (rh.flat) {
      indoor.forEach((r) => {
        const sh = new THREE.Shape()
        sh.moveTo(M(r.polygon[0].x), -M(r.polygon[0].y))
        for (let i = 1; i < r.polygon.length; i++) sh.lineTo(M(r.polygon[i].x), -M(r.polygon[i].y))
        sh.closePath()
        const g = new THREE.ExtrudeGeometry(sh, { depth: SLAB, bevelEnabled: false }); geos.push(g)
        nodes.push(<mesh key={`roof-${r.id}`} geometry={g} material={roofGravel} position={[0, top, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow castShadow />)
      })
      // Photovoltaik nach Süden (+z), 12° aufgeständert, 1 m Randabstand.
      const yR = top + SLAB
      const pvNodes: ReactNode[] = []
      const x0 = M(minX) + 1.1, x1 = M(maxX) - 1.1, z0 = M(minZ) + 1.2, z1 = M(maxZ) - 1.1
      const tilt = 0.21
      let k = 0
      for (let z = z0 + 0.5; z + 0.5 <= z1; z += 1.5) {
        for (let x = x0 + 0.86; x + 0.86 <= x1; x += 1.76) {
          const corners = [[x - 0.86, z - 0.5], [x + 0.86, z - 0.5], [x - 0.86, z + 0.5], [x + 0.86, z + 0.5]]
          if (!corners.every(([cx, cz]) => inside({ x: cx * 100, y: cz * 100 }))) continue
          pvNodes.push(
            <group key={`pv${k++}`} position={[x, yR + 0.16, z]}>
              <mesh rotation={[tilt, 0, 0]} material={pvMat} castShadow receiveShadow><boxGeometry args={[1.72, 0.035, 1.02]} /></mesh>
              <mesh position={[0, -0.07, -0.42]} material={metalDark}><boxGeometry args={[1.6, 0.16, 0.05]} /></mesh>
            </group>,
          )
        }
      }
      nodes.push(<group key="pv">{pvNodes}</group>)
      // zwei Entlüftungsrohre
      nodes.push(
        <mesh key="vent1" position={[M(minX) + 0.7, yR + 0.25, M(maxZ) - 0.8]} material={metalDark} castShadow><cylinderGeometry args={[0.06, 0.06, 0.5, 14]} /></mesh>,
        <mesh key="vent2" position={[M(maxX) - 0.8, yR + 0.25, M(minZ) + 0.7]} material={metalDark} castShadow><cylinderGeometry args={[0.06, 0.06, 0.5, 14]} /></mesh>,
      )
    } else {
      // Sattel-/Walmdach über der Hüllkante (aus HouseShell übernommen).
      const pad = tMax / 2 + cd
      const bx0 = M(minX) - pad, bx1 = M(maxX) + pad, bz0 = M(minZ) - pad, bz1 = M(maxZ) + pad
      const fw = bx1 - bx0, fd = bz1 - bz0, bcx = (bx0 + bx1) / 2, bcz = (bz0 + bz1) / 2
      const oh = 0.45
      const roofT = roofTextures()
      const roofMat = std({ color: dimc(style.roofTint), roughness: 0.82 })
      roofMat.map = tex(roofT.map, Math.max(3, fw / 1.2), 4); roofMat.bumpMap = tex(roofT.bump, Math.max(3, fw / 1.2), 4); roofMat.bumpScale = 0.012
      const ridgeAlongX = fw >= fd
      const spanPerp = ridgeAlongX ? fd : fw, spanRidge = ridgeAlongX ? fw : fd
      const rr = (spanPerp / 2 + oh) * rh.pitch
      const slope = Math.hypot(spanPerp / 2 + oh, rr)
      const ang = Math.atan2(rr, spanPerp / 2 + oh)
      const hipInset = style.roof === 'hip' ? Math.min(spanPerp / 2 + oh, (spanRidge + oh * 2) * 0.22) : 0
      const ridgeLen = spanRidge + oh * 2 - 2 * hipInset
      const g: ReactNode[] = []
      g.push(<mesh key="s1" position={[0, rr / 2, -(spanPerp / 4 + oh / 2)]} rotation={[-ang, 0, 0]} castShadow receiveShadow material={roofMat}><boxGeometry args={[spanRidge + oh * 2, 0.12, slope]} /></mesh>)
      g.push(<mesh key="s2" position={[0, rr / 2, (spanPerp / 4 + oh / 2)]} rotation={[ang, 0, 0]} castShadow receiveShadow material={roofMat}><boxGeometry args={[spanRidge + oh * 2, 0.12, slope]} /></mesh>)
      if (style.roof === 'hip') {
        const hang = Math.atan2(rr, hipInset || 0.001), hslope = Math.hypot(hipInset, rr)
        for (const s of [-1, 1]) g.push(<mesh key={`hip${s}`} position={[s * (spanRidge / 2 + oh - hipInset / 2), rr / 2, 0]} rotation={[0, 0, s * hang]} castShadow receiveShadow material={roofMat}><boxGeometry args={[hslope, 0.12, spanPerp + oh * 2]} /></mesh>)
      } else {
        for (const s of [-1, 1]) {
          const sh = new THREE.Shape(); sh.moveTo(-spanPerp / 2, 0); sh.lineTo(spanPerp / 2, 0); sh.lineTo(0, rr); sh.closePath()
          g.push(<mesh key={`g${s}`} position={[s * spanRidge / 2, 0, 0]} rotation={[0, s === 1 ? Math.PI / 2 : -Math.PI / 2, 0]} material={facadeMat}><shapeGeometry args={[sh]} /></mesh>)
        }
      }
      g.push(<mesh key="ridge" position={[0, rr, 0]} material={roofMat}><boxGeometry args={[ridgeLen, 0.12, 0.2]} /></mesh>)
      // Dachrinnen an beiden Traufen + Fallrohre mit Schwanenhals an den Ecken.
      for (const sz of [-1, 1]) {
        const zr = sz * (spanPerp / 2 + oh + 0.03)
        g.push(<mesh key={`rinne${sz}`} position={[0, -0.1, zr]} rotation={[0, 0, Math.PI / 2]} material={pipeMat} castShadow><cylinderGeometry args={[0.07, 0.07, spanRidge + oh * 2 - 0.06, 16]} /></mesh>)
        for (const sx of [-1, 1]) {
          const xp = sx * (spanRidge / 2 - 0.3), zw = sz * (spanPerp / 2 + 0.07)
          const yTop = -0.42, yBot = GROUND - eaves
          g.push(<mesh key={`fr${sz}${sx}`} position={[xp, (yTop + yBot) / 2, zw]} material={pipeMat} castShadow><cylinderGeometry args={[0.048, 0.048, yTop - yBot, 12]} /></mesh>)
          const dy = -0.12 - yTop, dzz = zr - zw
          g.push(<mesh key={`sh${sz}${sx}`} position={[xp, (yTop - 0.12) / 2, (zr + zw) / 2]} rotation={[Math.atan2(dzz, dy), 0, 0]} material={pipeMat}><cylinderGeometry args={[0.042, 0.042, Math.hypot(dy, dzz) + 0.04, 10]} /></mesh>)
        }
      }
      // Dachkasten (Untersicht) in Weiß, damit der Überstand nicht ins Leere zeigt.
      g.push(<mesh key="soffit" position={[0, -0.02, 0]} material={std({ color: dimc('#eeeae2'), roughness: 0.9 })}><boxGeometry args={[spanRidge + oh * 2 - 0.02, 0.04, spanPerp + oh * 2 - 0.02]} /></mesh>)
      nodes.push(<group key="roof" position={[bcx, eaves, bcz]} rotation={[0, ridgeAlongX ? 0 : Math.PI / 2, 0]}>{g}</group>)
    }

    return { nodes, mats, texs, geos }
  }, [rooms, walls, storeys, phase, daylightScale, style, garden])

  useEffect(() => {
    if (!built) return
    const { mats, texs, geos } = built
    return () => { mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose()); geos.forEach((g) => g.dispose()) }
  }, [built])

  return built ? <Static>{built.nodes}</Static> : null
}
