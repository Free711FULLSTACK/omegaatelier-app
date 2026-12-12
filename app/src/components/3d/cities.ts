/**
 * Städte als 3D-Umgebung (Claude, 22.11.2026). Bewusst ohne three-Import, damit
 * Menü und Einstellungen die Liste nutzen können, ohne den 3D-Chunk zu laden.
 * Modelle: `public/models/city/<id>.glb` (Desktop, Atlas 4096²) und
 * `<id>-2k.glb` (Mobil/schwache GPU, Atlas 2048²); Aufbereitung siehe
 * `_claude/tools/citybuild.py` und Übergabe §2C.
 */
import type { HouseStyle } from '@/lib/houseStyle'
import { modelInstalled, modelUrl } from '@/assets/modelRegistry'

export type CityId = 'amsterdam' | 'paris' | 'dresden'

/**
 * Lizenzschalter: Die Stadtmodelle stammen aus 3D Warehouse (Weitergabe an
 * Dritte ungeklärt, docs/ASSET-HERKUNFT.md). Im Dev-Server immer an; in einem
 * Produktions-Build nur mit `VITE_CITY_SCENES=1` — sonst gibt es keine
 * Stadtwahl und `vite.config.ts` lässt `models/city/` aus dem Build.
 */
export const CITY_SCENES_ENABLED: boolean = import.meta.env.DEV || import.meta.env.VITE_CITY_SCENES === '1'

const available = (city: CityId) => modelInstalled('city/' + city) || modelInstalled('city/' + city + '-2k')
export const CITY_IDS: CityId[] = CITY_SCENES_ENABLED ? (['amsterdam', 'paris', 'dresden'] as const).filter(available) : []

function cityFiles(city: CityId) {
  const full = 'city/' + city
  const light = full + '-2k'
  return {
    full: modelUrl(modelInstalled(full) ? full : light),
    light: modelUrl(modelInstalled(light) ? light : full),
  }
}

export const CITIES: Record<CityId, { label: string; place: string; full: string; light: string; houseStyle: HouseStyle }> = {
  amsterdam: {
    label: 'Amsterdam',
    place: 'Grachtenhaus in der Altstadt',
    ...cityFiles('amsterdam'),
    // „Fassade" in der Stadt: das eigene Haus passt sich der Straße an.
    houseStyle: { facade: 'klinker', facadeTint: '#ffffff', roof: 'gable', roofTint: '#5f6167' },
  },
  // 7. Arrondissement, Häuserzeile am Rand des Champ de Mars; die Hausfront
  // blickt über die Straße direkt auf den Eiffelturm (~200 m, 2° neben der Achse).
  paris: {
    label: 'Paris',
    place: 'Stadthaus mit Blick auf den Eiffelturm',
    ...cityFiles('paris'),
    // Kalkstein und Zinkgrau wie die Haussmann-Nachbarn. Glatter Putz in
    // Kalksteinton — „stone" nutzt die Klinkertextur und wirkte rot (Runde 5).
    houseStyle: { facade: 'plaster', facadeTint: '#efe3cc', roof: 'hip', roofTint: '#7f8790' },
  },
  // Neumarkt: Häuserzeile 54 m westlich der Frauenkirche, Hausfront zur Kirche.
  // Das Modell hat keinen Boden — citybuild.py ergänzt Granitpflaster (--ground cobble).
  dresden: {
    label: 'Dresden',
    place: 'Stadthaus am Neumarkt vor der Frauenkirche',
    ...cityFiles('dresden'),
    houseStyle: { facade: 'plaster', facadeTint: '#e6cdaa', roof: 'gable', roofTint: '#7f8790' },
  },
}

export function isCityId(v: unknown): v is CityId {
  return typeof v === 'string' && (CITY_IDS as string[]).includes(v)
}
