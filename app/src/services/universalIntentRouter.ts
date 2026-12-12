/** Local, deterministic fallback for the unavailable ZIP. No LLM/network calls. */
import type { PlanDocument, Point, Selection } from '@/types'
import type { HrVectorMap } from '@/features/robomap/homerun'
import { canTargetRooms } from '@/features/robomap/homerun'
import { normalize } from '@/features/robomap/deviceActions'

export type CleaningCommand = 'start' | 'pause' | 'stop' | 'home' | 'locate'
export type CleaningStep =
  | { kind: 'command'; action: CleaningCommand }
  | { kind: 'rooms'; roomIds: number[]; roomNames: string[]; passes: number; map: HrVectorMap }
export interface CleaningChain {
  /** One atomic job. Multi-job scheduling is deliberately not implemented. */
  steps: CleaningStep[]
  robotUrl: string
}
export type FloorplanMutation = {
  planId: string; floorId: string; updatedAt: string
} & (
  | { kind: 'rename-room'; roomId: string; name: string; previousName: string }
  | { kind: 'move-furniture'; furnitureId: string; from: Point; to: Point }
)
export type UniversalIntent =
  | { kind: 'cleaning'; summary: string; chain: CleaningChain; requiresFloorConfirmation: boolean }
  | { kind: 'floorplan'; summary: string; mutation: FloorplanMutation }
  | { kind: 'message'; summary: string }
export interface IntentContext {
  doc: PlanDocument | null
  selection?: Selection
  map?: HrVectorMap | null
  robotUrl?: string
}
const message = (summary: string): UniversalIntent => ({ kind: 'message', summary })
const unquote = (s: string) => s.trim().replace(/^["„“']|["„“']$/g, '').trim()
const actions: Record<string, CleaningCommand> = {
  'reinige die ganze wohnung': 'start', 'wohnung reinigen': 'start', 'reinigung starten': 'start',
  'reinigung pausieren': 'pause', 'pause': 'pause', 'reinigung stoppen': 'stop', 'stopp': 'stop',
  'zur ladestation': 'home', 'zur station': 'home', 'roboter suchen': 'locate',
}
const cleanRequest = (input: string) => /^(?:reinige|sauge|putze)\s+(.+)$/i.exec(input.trim().replace(/^bitte\s+/i, ''))
export function requiresRobotMap(input: string): boolean {
  const text = input.trim().replace(/^bitte\s+/i, '')
  const q = normalize(text)
  return text.length <= 1000 && !!cleanRequest(text) && !Object.hasOwn(actions, q) &&
    !/\b(nicht|kein|keine|keinen|ohne|oder|vielleicht|falls|morgen|spaeter|danach|dann|anschliessend)\b/.test(q)
}

export function routeUniversalIntent(input: string, context: IntentContext): UniversalIntent {
  const text = input.trim().replace(/^bitte\s+/i, '')
  const q = normalize(text)
  if (!text || text.length > 1000) return message('Bitte einen kurzen, eindeutigen Auftrag eingeben (maximal 1.000 Zeichen).')
  if (/\b(nicht|kein|keine|keinen|ohne|oder|vielleicht|falls|morgen|spaeter|danach|dann|anschliessend)\b/.test(q)) {
    return message('Mehrdeutige, verneinte oder zeitversetzte Aufträge werden nicht ausgeführt. Bitte einen einzelnen Auftrag formulieren.')
  }
  const floor = context.doc?.floors.find(f => f.id === context.doc?.activeFloorId)
  const rename = /^benenne\s+(?:den\s+)?raum\s+(.+?)\s+(?:in|zu)\s+(.+?)\s+um[.!]?$/i.exec(text)
  if (rename) {
    if (!floor || !context.doc) return message('Bitte zuerst einen Grundriss im Editor öffnen.')
    const rooms = floor.rooms.filter(r => normalize(r.name) === normalize(unquote(rename[1])))
    const name = unquote(rename[2])
    if (rooms.length !== 1 || !name || name.length > 80) return message('Raum nicht eindeutig gefunden oder neuer Name zu lang (maximal 80 Zeichen).')
    if (rooms[0].name === name) return message('Der Raum trägt diesen Namen bereits.')
    return {
      kind: 'floorplan', summary: `Raum „${rooms[0].name}“ in „${name}“ umbenennen. Rückgängig ist im Editor möglich.`,
      mutation: { kind: 'rename-room', planId: context.doc.id, floorId: floor.id, updatedAt: context.doc.updatedAt,
        roomId: rooms[0].id, previousName: rooms[0].name, name },
    }
  }
  const move = /^verschiebe\s+(?:das\s+)?(?:ausgewählte\s+möbel|ausgewaehlte\s+moebel|auswahl)\s+(\d+(?:[.,]\d+)?)\s*(cm|m)\s+nach\s+(links|rechts|oben|unten)[.!]?$/i.exec(text)
  if (move) {
    if (!floor || !context.doc) return message('Bitte zuerst einen Grundriss im Editor öffnen.')
    const sel = context.selection
    const item = sel?.type === 'furniture' && sel.ids.length === 1 ? floor.furniture.find(f => f.id === sel.ids[0]) : null
    if (!item || item.locked) return message('Bitte genau ein entsperrtes Möbelstück im Editor auswählen.')
    const cm = Number(move[1].replace(',', '.')) * (move[2].toLowerCase() === 'm' ? 100 : 1)
    if (!Number.isFinite(cm) || cm <= 0 || cm > 1000) return message('Die Verschiebung muss zwischen 0 und 1.000 cm liegen.')
    const direction = move[3].toLowerCase()
    const to = { x: item.position.x + (direction === 'links' ? -cm : direction === 'rechts' ? cm : 0),
      y: item.position.y + (direction === 'oben' ? -cm : direction === 'unten' ? cm : 0) }
    if (to.x < 0 || to.y < 0 || to.x > floor.extent.width || to.y > floor.extent.height) return message('Die Zielposition liegt außerhalb des Grundrisses.')
    return { kind: 'floorplan', summary: `Ausgewähltes Möbelstück ${cm} cm nach ${direction} verschieben. Rückgängig ist im Editor möglich.`,
      mutation: { kind: 'move-furniture', planId: context.doc.id, floorId: floor.id, updatedAt: context.doc.updatedAt,
        furnitureId: item.id, from: { ...item.position }, to } }
  }
  if (Object.hasOwn(actions, q)) return { kind: 'cleaning', summary: `Roboterauftrag: ${text}.`,
    chain: { steps: [{ kind: 'command', action: actions[q] }], robotUrl: context.robotUrl ?? '' }, requiresFloorConfirmation: false }
  const clean = cleanRequest(text)
  if (clean) {
    const passes = /\s+zweimal[.!]?$/i.test(clean[1]) ? 2 : 1
    const names = clean[1].replace(/\s+(?:einmal|zweimal)[.!]?$/i, '').replace(/[.!]$/, '')
      .split(/\s+und\s+|\s*,\s*/i).map(n => unquote(n.replace(/^(?:die|das|den)\s+/i, '')))
    const map = context.map
    if (!map || !canTargetRooms(map)) return message('Keine überprüfbare Gerätekarte verfügbar. Bitte die lokale HomeRun-Bridge und ihre Karte prüfen. Es wird kein Gesamtwohnungsauftrag als Ersatz gestartet.')
    const rooms = names.map(name => map.rooms.filter(r => normalize(r.name) === normalize(name)))
    if (!names.length || rooms.some(found => found.length !== 1)) return message('Mindestens ein Raum ist auf der Gerätekarte nicht eindeutig vorhanden. Bitte die exakten Raumnamen verwenden.')
    const selected = rooms.map(found => found[0])
    if (new Set(selected.map(r => r.id)).size !== selected.length) return message('Ein Raum wurde mehrfach genannt. Bitte die Auswahl korrigieren.')
    return { kind: 'cleaning', summary: `Nur ${selected.map(r => r.name).join(' und ')} reinigen · ${passes} ${passes > 1 ? 'Durchgänge' : 'Durchgang'}.`,
      chain: { robotUrl: context.robotUrl ?? '', steps: [{ kind: 'rooms', roomIds: selected.map(r => r.id), roomNames: selected.map(r => r.name), passes, map }] },
      requiresFloorConfirmation: map.map_source === 'stored' }
  }
  return message('Lokal unterstützt: „Reinige Küche“, „Reinige Küche und Flur zweimal“, „Reinigung pausieren“, „Zur Ladestation“, „Benenne Raum Küche in Kochbereich um“ oder „Verschiebe Auswahl 20 cm nach rechts“. Unbekannte Aufträge verändern nichts.')
}
