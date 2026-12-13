import { HomeRun, loadConfig, supports } from '@/features/robomap/homerun'
import { usePlanStore } from '@/store/usePlanStore'
import { requiresRobotMap, routeUniversalIntent, type CleaningChain, type FloorplanMutation, type UniversalIntent } from './universalIntentRouter'

/** Read-only planning. Never calls Gemini or a cloud model. */
export async function planAssistantIntent(input: string): Promise<UniversalIntent> {
  const cfg = loadConfig()
  if (requiresRobotMap(input)) assertLocalBridge(cfg.url)
  const map = requiresRobotMap(input) ? await new HomeRun(cfg).map(true) : null
  const { doc, selection } = usePlanStore.getState()
  return routeUniversalIntent(input, { doc, selection, map, robotUrl: cfg.url })
}

/** Private LAN or loopback only; do not silently send commands to a public URL. */
export function assertLocalBridge(raw: string): void {
  const url = new URL(raw)
  const h = url.hostname.toLowerCase()
  const octets = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h) ? h.split('.').map(Number) : []
  const privateV4 = octets.length === 4 && octets.every(n => n >= 0 && n <= 255) &&
    (octets[0] === 127 || octets[0] === 10 || (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31))
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      !(h === 'localhost' || h === '[::1]' || h.endsWith('.local') || privateV4)) {
    throw new Error('Die lokale Side-Bubble benötigt eine Bridge auf localhost oder im privaten Heimnetz. Öffentliche Bridge-Adressen werden nicht verwendet.')
  }
}

let executing = false
export async function executeCleaningChain(chain: CleaningChain, confirmedFloor = false): Promise<string> {
  if (executing) throw new Error('Ein Auftrag wird bereits übermittelt.')
  if (chain.steps.length !== 1) throw new Error('Nur ein atomarer Reinigungsauftrag ist unterstützt. Mehrere Fahrten werden nicht ungeprüft verkettet.')
  const cfg = loadConfig()
  assertLocalBridge(cfg.url)
  if (cfg.url !== chain.robotUrl) throw new Error('Die Bridge-Verbindung hat sich geändert. Bitte den Auftrag neu planen.')
  executing = true
  try {
    const hr = new HomeRun(cfg)
    const [state, caps] = await Promise.all([hr.state(), hr.caps()])
    if (!state.connected || state.online === false || (state.source === 'cloud' && state.online !== true) ||
        (state.last_update != null && Date.now()/1000 - state.last_update >= 60)) throw new Error('Der Roboter ist nicht verbunden. Es wurde kein Auftrag gesendet.')
    const step = chain.steps[0]
    if (step.kind === 'command') {
      if (!['start', 'pause', 'stop', 'home', 'locate'].includes(step.action) || !supports(caps, step.action)) {
        throw new Error('Diese Aktion wird von der aktiven Bridge nicht unterstützt.')
      }
      if (step.action === 'start' && !['idle', 'docked', 'charging', 'paused'].includes(state.state)) {
        throw new Error('Der Roboter ist nicht bereit für einen neuen Reinigungsauftrag.')
      }
      if ((step.action === 'pause' && state.state !== 'cleaning') ||
          (step.action === 'stop' && !['cleaning', 'paused', 'returning'].includes(state.state)) ||
          (step.action === 'home' && !['cleaning', 'paused', 'idle'].includes(state.state))) {
        throw new Error('Der Gerätestatus hat sich geändert. Bitte prüfe den Auftrag erneut.')
      }
      await hr.command(step.action)
    } else {
      if (caps.profile !== 'cloud' || !caps.features?.includes('room_target')) {
        throw new Error('Die aktive Bridge bietet keine überprüfte Karten-Raumzielreinigung an. Bitte die vorhandene Roboteransicht verwenden; es wurde kein Befehl gesendet.')
      }
      if (!['idle', 'docked', 'charging'].includes(state.state)) throw new Error('Der Roboter ist nicht bereit für eine neue Raumreinigung.')
      if (![1, 2].includes(step.passes) || step.roomIds.length !== step.roomNames.length || !step.roomIds.length ||
          new Set(step.roomIds).size !== step.roomIds.length || !step.roomIds.every(id => Number.isInteger(id) && id >= 0 && id <= 255)) {
        throw new Error('Ungültige Raumauswahl.')
      }
      if (!step.roomIds.every((id, i) => step.map.rooms.some(r => r.id === id && r.name === step.roomNames[i]))) {
        throw new Error('Karte oder Raumnamen haben sich geändert. Bitte den Auftrag neu planen.')
      }
      // cleanMapRooms fetches a fresh revision once and checks floor, source, IDs and exact names.
      await hr.cleanMapRooms(step.map, step.roomIds, step.passes, confirmedFloor)
    }
    return state.source === 'sim' ? 'Auftrag an den Simulator übermittelt – kein reales Gerät gesteuert.' : 'Auftrag an die lokale Bridge übermittelt. Die tatsächliche Fahrt bitte am Gerät prüfen.'
  } finally { executing = false }
}

export function applyFloorplanMutation(mutation: FloorplanMutation): string {
  const store = usePlanStore.getState()
  const doc = store.doc
  if (!doc || doc.id !== mutation.planId || doc.activeFloorId !== mutation.floorId || doc.updatedAt !== mutation.updatedAt) {
    throw new Error('Der Grundriss hat sich seit der Vorschau geändert. Bitte den Auftrag neu planen.')
  }
  const floor = doc.floors.find(f => f.id === mutation.floorId)
  if (!floor) throw new Error('Die Etage ist nicht mehr vorhanden.')
  if (mutation.kind === 'rename-room') {
    const room = floor.rooms.find(r => r.id === mutation.roomId)
    if (!room || room.name !== mutation.previousName || !mutation.name.trim() || mutation.name.length > 80) throw new Error('Ungültige Raumänderung.')
    store.updateDoc(d => {
      d.floors.find(f => f.id === mutation.floorId)!.rooms.find(r => r.id === mutation.roomId)!.name = mutation.name.trim()
    })
  } else {
    const item = floor.furniture.find(f => f.id === mutation.furnitureId)
    const { x, y } = mutation.to
    if (!item || item.locked || item.position.x !== mutation.from.x || item.position.y !== mutation.from.y ||
        !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > floor.extent.width || y > floor.extent.height ||
        Math.hypot(x - item.position.x, y - item.position.y) > 1000) throw new Error('Ungültige Möbelverschiebung.')
    store.updateDoc(d => {
      d.floors.find(f => f.id === mutation.floorId)!.furniture.find(f => f.id === mutation.furnitureId)!.position = { x, y }
    })
  }
  return 'Grundriss geändert. Mit Rückgängig im Editor lässt sich die Änderung zurücknehmen.'
}
