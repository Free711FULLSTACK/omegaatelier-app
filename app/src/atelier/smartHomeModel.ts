import { DEVICES } from '@/data/devices'
import { planDevicesToTwin } from '@/lib/deviceTwin'
import { deriveLightSources } from '@/lib/lighting'
import { modeStateFor } from '@/lib/modeState'
import { clamp, pointInPolygon } from '@/lib/utils'
import type { Device } from '@/domain'
import type { Floor, ModeKey, PlacedDevice, PlanDocument } from '@/types'

export const HOME_SCENES = ['morning', 'film', 'night', 'away'] as const satisfies readonly ModeKey[]
export type HomeScene = typeof HOME_SCENES[number]

const catalog = new Map(DEVICES.map(item => [item.id, item]))
const lookup = (id: string) => catalog.get(id)?.category

/** Imported plans and starter templates often contain only coordinates. Keep the
 *  inferred room transient so moving a device later cannot leave a stale binding. */
export function locateDevices(floor: Floor): PlacedDevice[] {
  const validIds = new Set(floor.rooms.map(room => room.id))
  return floor.devices.map(device => {
    if (device.roomId && validIds.has(device.roomId)) return device
    const room = floor.rooms.find(r => pointInPolygon(device.position, r.polygon))
    return { ...device, roomId: room?.id }
  })
}

/** Only the demonstration plan is passed here. Switching scenes restores each
 *  fixture's original recipe, including individual night lights in the villa. */
export function previewHouse(
  house: PlanDocument, mode: HomeScene, activeFloorId: string, levels: ReadonlyMap<string, number>,
): PlanDocument {
  const floors = house.floors.map(floor => {
    const devices = locateDevices(floor).map((located, index) => {
      const device = floor.devices[index]
      const level = located.roomId && levels.get(located.roomId)
      if (typeof level !== 'number' || !Number.isFinite(level) || lookup(device.deviceId) !== 'light') return device
      const brightness = clamp(Math.round(level), 0, 100)
      const state = { ...device.modeState?.[mode], on: brightness > 0, brightness }
      return { ...device, modeState: { ...device.modeState, [mode]: state } }
    })
    return { ...floor, devices }
  })
  return { ...house, floors, activeFloorId, activeModeKey: mode }
}

export function lightsByRoom(floor: Floor, mode: ModeKey) {
  const lights = deriveLightSources({ devices: locateDevices(floor), mode, lookup })
  return floor.rooms.flatMap(room => {
    const fixtures = lights.filter(light => light.roomId === room.id)
    if (!fixtures.length) return []
    const lit = fixtures.filter(light => light.on)
    const brightness = lit.length
      ? Math.round(100 * lit.reduce((sum, light) => sum + light.intensity, 0) / lit.length)
      : 0
    return [{ room, fixtures, lit, brightness }]
  })
}

export type RoomLights = ReturnType<typeof lightsByRoom>[number]

/** The local twin is a simulation. Map scene values onto its capabilities only.
 *  No runtime, cloud, or connector commands are involved. */
export function simulationDevices(floor: Floor, mode: ModeKey): Device[] {
  const placed = locateDevices(floor)
  return planDevicesToTwin(placed, mode).map((device, index) => {
    const item = placed[index]
    const category = lookup(item.deviceId) ?? 'other'
    const state = { ...modeStateFor(category, mode), ...item.modeState?.[mode] }
    const title = typeof item.note === 'string' && item.note.trim()
    const passive = !device.capabilities.some(c => c.kind === 'OnOff' || c.kind === 'Lock')
    return {
      ...device,
      name: title || (passive && catalog.get(item.deviceId)?.name) || device.name,
      capabilities: device.capabilities.map(capability => {
        switch (capability.kind) {
          case 'Lock':
            if (typeof state.locked === 'boolean') return { ...capability, locked: state.locked }
            break
          case 'OnOff':
            if (category === 'speaker' && typeof state.volume === 'number') return { ...capability, on: state.volume > 0 }
            if (typeof state.on === 'boolean') return { ...capability, on: state.on }
            break
          case 'Color':
            if (typeof state.color === 'string' && /^#[0-9a-f]{6}$/i.test(state.color)) return { ...capability, hex: state.color }
            break
          case 'Position':
            if (typeof state.position === 'number') return { ...capability, percent: clamp(state.position, 0, 100) }
            break
        }
        return capability
      }),
    }
  })
}
