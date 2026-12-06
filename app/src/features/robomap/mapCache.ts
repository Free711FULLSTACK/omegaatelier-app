/**
 * mapCache.ts — letzte Roboterkarte im Browser (Runde 18, Claude).
 *
 * Die Cloud-Karte braucht 10–20 s. Bis dahin war die Fläche leer („Karte wird geladen“).
 * Jetzt erscheint sofort die zuletzt geladene Karte, die frische ersetzt sie still.
 * IndexedDB statt localStorage: Vektorkarten sind zu groß für das 5-MB-Limit und
 * localStorage blockiert den Hauptthread. Fehler sind egal (privater Modus, Speicher voll).
 * Nur auf diesem Gerät, pro Bridge-Adresse; kein Versand.
 */
import type { HrVectorMap } from './homerun'

const DB = 'omega-robomap', STORE = 'maps'

/** Öffnet die Datenbank und legt den Speicher an, falls er fehlt — auch wenn die DB
 *  schon (ohne Speicher) existiert, z. B. nach einem abgebrochenen ersten Öffnen. */
function open(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = version ? indexedDB.open(DB, version) : indexedDB.open(DB)
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE) }
    req.onsuccess = () => {
      const db = req.result
      if (db.objectStoreNames.contains(STORE)) return resolve(db)
      const next = db.version + 1
      db.close()
      open(next).then(resolve, reject)
    }
    req.onerror = () => reject(req.error)
  })
}

export async function readCachedMap(key: string): Promise<HrVectorMap | null> {
  try {
    const db = await open()
    return await new Promise((resolve) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
      r.onsuccess = () => resolve((r.result as HrVectorMap | undefined) ?? null)
      r.onerror = () => resolve(null)
    })
  } catch { return null }
}

export async function saveCachedMap(key: string, map: HrVectorMap): Promise<void> {
  try {
    const db = await open()
    db.transaction(STORE, 'readwrite').objectStore(STORE).put(map, key)
  } catch { /* egal */ }
}
