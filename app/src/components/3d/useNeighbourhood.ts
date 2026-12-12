/**
 * useNeighbourhood — welche Welt die 3D-Ansicht zeigt.
 *
 * Die Regel ist einfach und folgt dem Architekturentwurf: **gemessen schlägt
 * angenommen, aber angenommen schlägt leer.**
 *
 *   • Der Plan kennt keinen Ort → der prozedurale Generator liefert eine
 *     plausible Siedlung. Genau wie bisher.
 *   • Der Plan kennt seinen Ort → OSM wird abgerufen und die **echte**
 *     Nachbarschaft gebaut. Bis die Antwort da ist, steht die erzeugte Welt;
 *     der Wechsel ist ein einzelnes Re-Render, kein Ladebildschirm.
 *   • Der Abruf scheitert oder der Ort ist nicht erfasst → die erzeugte Welt
 *     bleibt stehen.
 *
 * Der Nutzer sieht also nie eine leere Fläche, und die Ansicht weiß jederzeit,
 * was sie zeigt (`source`), damit die Oberfläche es benennen kann.
 */

import { useEffect, useMemo, useState } from 'react'
import {
  generateNeighbourhood, neighbourhoodFromOsm, seedForPlan,
  type CityStyle, type Neighbourhood, type WorldDetail,
} from '@/lib/world'
import { worldOsmSource } from '@/lib/composer/sources/overpass'
import { worldAlkisSource, WORLD_LIMITS } from '@/lib/composer/sources/alkis'
import { extractCadastreBuildings, extractParcels, parcelAtPoint } from '@/lib/composer/resolvers/alkisResolver'
import { applyLod2, withoutOwnParcel, withoutOwnWithin, worldBuildingsFromCadastre } from '@/lib/composer/resolvers/alkisWorld'
import { lod2Source } from '@/lib/composer/sources/lod2'
import { extractBuildings, extractPois, extractRoads, pickOwnBuilding } from '@/lib/composer/resolvers/osmResolver'
import { polygonCentroid } from '@/lib/composer/geo'
import { plainFrame, polygonToLocal } from '@/lib/composer/frame'
import type { PlanGeo } from '@/types'

export type WorldSource = 'generated' | 'osm' | 'cadastre'

/**
 * Radius der Katasterabfrage für die Nachbarschaft. Passt zum weiten
 * OSM-Radius (`WORLD_RADII.buildingM`), damit beide Quellen dasselbe Gebiet
 * beschreiben — sonst endete die Bebauung mitten in der Straße.
 */
const WORLD_ALKIS_RADIUS_M = 240

export interface NeighbourhoodResult {
  world: Neighbourhood
  source: WorldSource
  /** Läuft gerade ein Abruf? Für einen dezenten Hinweis in der Oberfläche. */
  loading: boolean
}

export interface UseNeighbourhoodInput {
  planId: string
  geo?: PlanGeo
  style: CityStyle
  detail: WorldDetail
  /** Mittelpunkt des Plans in Weltmetern. */
  centre: { x: number; z: number }
  widthM: number
  depthM: number
  /** Abschaltbar, damit die Ansicht auch offline berechenbar bleibt. */
  enabled?: boolean
}

export function useNeighbourhood(input: UseNeighbourhoodInput): NeighbourhoodResult {
  const { planId, geo, style, detail, centre, widthM, depthM, enabled = true } = input

  // Die erzeugte Welt ist immer da — sie kostet nichts und ist der Rückfall.
  const generated = useMemo(
    () => generateNeighbourhood({
      style, centre, widthM, depthM, detail, seed: seedForPlan(planId, style),
    }),
    [style, centre.x, centre.z, widthM, depthM, detail, planId],
  )

  const query = useMemo(() => enabled && geo
    ? { planId, geo: { lat: geo.lat, lng: geo.lng }, style, detail, centre }
    : null, [enabled, geo?.lat, geo?.lng, style, detail, centre.x, centre.z, planId])
  const [result, setResult] = useState<{ query: SurveyQuery; data?: SurveyData } | null>(null)

  useEffect(() => {
    if (!query) return
    const ac = new AbortController()
    void loadNeighbourhood(query, ac.signal, data => setResult({ query, data }))
      .catch(() => { /* Keep the last usable stage on a malformed response. */ })
      .finally(() => {
        if (!ac.signal.aborted) setResult(current => current?.query === query ? current : { query })
      })
    return () => ac.abort()
  }, [query])

  // An old answer can still be in React state for the first render after
  // a location change. Show the generated fallback until this query publishes.
  const current = result?.query === query ? result : null
  return {
    world: current?.data?.world ?? generated,
    source: current?.data?.source ?? 'generated',
    loading: !!query && !current,
  }
}

type SurveyQuery = Pick<UseNeighbourhoodInput, 'planId' | 'style' | 'detail' | 'centre'> & { geo: PlanGeo }
type SurveyData = Pick<NeighbourhoodResult, 'world' | 'source'>

/** Resolve the first usable map independently of slow height data.
 * Both stages check for cancellation even when a transport ignores abort. */
export async function loadNeighbourhood(
  { planId, geo, style, detail, centre }: SurveyQuery,
  signal: AbortSignal,
  onData: (data: SurveyData) => void,
  sources = { osm: worldOsmSource, cadastre: worldAlkisSource, lod2: lod2Source },
): Promise<void> {
  if (signal.aborted) return
  const at = { lat: geo.lat, lng: geo.lng }
  const heights = sources.lod2.fetchAround(at, undefined, undefined, signal).catch(() => [])
  const [result, alkisSite] = await Promise.all([
    sources.osm.fetchSite(at, signal).catch(() => undefined),
    sources.cadastre.fetchSite(at, WORLD_ALKIS_RADIUS_M, signal, WORLD_LIMITS).catch(() => undefined),
  ])
  if (signal.aborted || (!result && !alkisSite)) return

  // Keep the entire survey in local metres until the last step. Only
  // rendered geometry is translated to the centre of the plan.
  const frame = plainFrame(at)
  const reference = { x: 0, y: 0 }
  const osmBuildings = result ? extractBuildings(result, frame, undefined) : []
  const roads = result ? extractRoads(result, frame, reference) : []
  const pois = result ? extractPois(result, frame, reference) : []
  const cadastre = alkisSite ? extractCadastreBuildings(alkisSite) : []
  // A closed GeoJSON ring repeats the first corner. Use the same area
  // centroid as OSM so that corner cannot displace the roof or LoD2 match.
  let fromCadastre = worldBuildingsFromCadastre(cadastre, frame, osmBuildings, reference)
    .map(b => ({ ...b, centre: polygonCentroid(b.footprint) }))
  if (fromCadastre.length && alkisSite) {
    const own = parcelAtPoint(at, extractParcels(alkisSite))
    fromCadastre = own
      ? withoutOwnParcel(fromCadastre, polygonToLocal(frame, own.ring))
      : withoutOwnWithin(fromCadastre, reference, 12)
  }

  const cadastral = fromCadastre.length > osmBuildings.length
  const buildings = cadastral ? fromCadastre : osmBuildings
  if (!buildings.length && !roads.length) return
  const shift = (p: { x: number; y: number }) => ({ x: p.x + centre.x, y: p.y + centre.z })
  const shiftedRoads = roads.map(r => ({ ...r, path: r.path.map(shift) }))
  const shiftedPois = pois.map(p => ({ ...p, at: shift(p.at) }))
  const publish = (items: typeof buildings) => {
    const world = neighbourhoodFromOsm({
      style, detail, centre,
      buildings: items.map(b => ({ ...b, footprint: b.footprint.map(shift), centre: shift(b.centre) })),
      roads: shiftedRoads,
      pois: shiftedPois,
      ownId: cadastral ? undefined : pickOwnBuilding(items)?.osmId,
      seed: seedForPlan(planId, style),
    })
    if (!world.houses.length && !world.network.segments.length) return
    onData({ world, source: cadastral ? 'cadastre' : 'osm' })
  }
  publish(buildings)
  if (!cadastral) return
  const lod2 = await heights
  if (!lod2.length || signal.aborted) return
  const applied = applyLod2(fromCadastre, lod2, frame)
  if (applied.matched) publish(applied.buildings)
}
