import type { Floor, Point } from '@/types'

/** Gültiger Bereich für eingetippte Wandlängen, in Zentimetern. */
export const WALL_LENGTH_MIN_CM = 5
export const WALL_LENGTH_MAX_CM = 10000

/** „3,20" / „3.2" / „3,2 m" → 320 (cm). `null`, wenn keine gültige Zahl. */
export function parseMeters(input: string): number | null {
  const n = Number(input.replace(/m/gi, '').trim().replace(',', '.'))
  if (!Number.isFinite(n)) return null
  const cm = Math.round(n * 1000) / 10
  return cm >= WALL_LENGTH_MIN_CM && cm <= WALL_LENGTH_MAX_CM ? cm : null
}

/** 320 → „3,20 m" */
export function formatMeters(cm: number): string {
  return (cm / 100).toLocaleString('de', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m'
}

export function wallLengthCm(w: { a: Point; b: Point }): number {
  return Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
}

/**
 * Setzt eine Wand auf `cm` Länge, indem ihr Endpunkt `b` entlang der Wand
 * wandert. Jeder Wandendpunkt und jede Raumecke, die genau auf `b` lag, wandert
 * mit — so bleiben Anschlüsse und Raumpolygone geschlossen.
 *
 * Arbeitet auf dem übergebenen (Entwurfs-)Geschoss, also innerhalb von
 * `updateDoc`, damit die Änderung ein einziger Undo-Schritt ist.
 * Vorher steckte diese Logik im „Größe ändern"-Dialog von PlanWorkspace.
 */
export function setWallLength(floor: Floor, wallId: string, cm: number): boolean {
  const wall = floor.walls.find((w) => w.id === wallId)
  if (!wall) return false
  const { a, b } = wall
  const old = wallLengthCm(wall)
  if (!old || !Number.isFinite(cm) || cm < WALL_LENGTH_MIN_CM || cm > WALL_LENGTH_MAX_CM) return false
  const bx = b.x, by = b.y
  const end = { x: a.x + ((b.x - a.x) * cm) / old, y: a.y + ((b.y - a.y) * cm) / old }
  const move = (p: Point) => (Math.hypot(p.x - bx, p.y - by) < 0.01 ? { ...end } : p)
  for (const w of floor.walls) { w.a = move(w.a); w.b = move(w.b) }
  for (const r of floor.rooms) r.polygon = r.polygon.map(move)
  return true
}
