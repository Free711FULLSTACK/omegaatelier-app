/**
 * Fallback adapter for the existing Python map_vector.py decoder.
 * Accepts its normalized JSON, not undocumented Tuya binary/DP frames.
 * Unknown map formats fail closed rather than inventing room coordinates.
 */
import type { HrVectorMap } from '../app/src/features/robomap/homerun.ts'

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const pair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(finite)
const pairs = (value: unknown): value is Array<[number, number]> => Array.isArray(value) && value.length <= 2_000_000 && value.every(pair)
export function decodeTuyaMap(payload: unknown): HrVectorMap {
  let data = payload
  if (typeof payload === 'string') {
    if (payload.length > 16_000_000) throw new Error('Map payload exceeds size limit')
    try { data = JSON.parse(payload) } catch { throw new Error('Expected normalized map JSON from the existing Python bridge') }
  }
  if (!record(data) || data.ok !== true || !finite(data.width) || !finite(data.height) ||
      !Number.isInteger(data.width) || !Number.isInteger(data.height) || data.width <= 0 || data.height <= 0 ||
      data.width > 100_000 || data.height > 100_000 || !finite(data.resolution_cm) || data.resolution_cm <= 0 ||
      !pair(data.origin) || !pairs(data.walls) || !Array.isArray(data.rooms) || data.rooms.length > 256 ||
      !(data.charger_px === null || pair(data.charger_px))) throw new Error('Invalid normalized map geometry')
  const ids = new Set<number>()
  for (const room of data.rooms) {
    if (!record(room) || !finite(room.id) || !Number.isInteger(room.id) || room.id < 0 || room.id > 255 || ids.has(room.id) ||
        typeof room.name !== 'string' || !room.name.trim() || room.name.length > 256 ||
        !finite(room.area_m2) || room.area_m2 < 0 || !Array.isArray(room.rings) || !room.rings.every(pairs)) {
      throw new Error('Invalid normalized map room')
    }
    ids.add(room.id)
  }
  if (data.path !== undefined && !pairs(data.path)) throw new Error('Invalid map path')
  if (data.robot_px !== undefined && data.robot_px !== null && !pair(data.robot_px)) throw new Error('Invalid robot position')
  if (data.layout_revision !== undefined && typeof data.layout_revision !== 'string') throw new Error('Invalid layout revision')
  if (data.map_source !== undefined && !['stored', 'realtime', 'cached'].includes(String(data.map_source))) throw new Error('Invalid map source')
  if (data.room_reference !== undefined && data.room_reference !== 'last_cleaning') throw new Error('Invalid room reference')
  if (data.floor !== undefined && typeof data.floor !== 'string') throw new Error('Invalid floor name')
  for (const key of ['map_id', 'floor_id']) {
    if (data[key] !== undefined && typeof data[key] !== 'string' && !finite(data[key])) throw new Error('Invalid map identity')
  }
  return structuredClone(data) as unknown as HrVectorMap
}
