/**
 * materialSlots.ts — v17.
 *
 * Pure data describing the material choices the user can pick from in the
 * PropertyPanel. The 3D view reads the same `key` strings to look up its
 * actual THREE materials (see ThreeDView.tsx > UPHOLSTERY_SLOTS / WOOD_SLOTS).
 *
 * Keep this file small + dependency-free so it can be imported into the
 * main bundle without pulling three.js in.
 */

export interface MaterialSlot {
  /** Unique identifier; written into PlacedFurniture.materialKey */
  key: string
  /** Display name shown in tooltip */
  label: string
  /** CSS color used for the picker swatch */
  swatch: string
}

export const UPHOLSTERY_SLOTS: MaterialSlot[] = [
  { key: 'fabricBeige',  label: 'Stoff Beige',   swatch: '#cdb992' },
  { key: 'fabricGray',   label: 'Stoff Grau',    swatch: '#9b9b96' },
  { key: 'fabricBlue',   label: 'Stoff Blau',    swatch: '#5a7da0' },
  { key: 'fabricGreen', label: 'Stoff Salbei', swatch: '#7f9078' },
  { key: 'fabricTerra', label: 'Stoff Terrakotta', swatch: '#c1826a' },
  { key: 'fabricAnthracite', label: 'Stoff Anthrazit', swatch: '#54565c' },
  { key: 'leatherCognac', label: 'Leder Cognac', swatch: '#a3653a' },
  { key: 'leatherBlack', label: 'Leder Schwarz', swatch: '#2a2724' },
]

export const WOOD_SLOTS: MaterialSlot[] = [
  { key: 'oak',    label: 'Eiche',   swatch: '#bb8a59' },
  { key: 'ash', label: 'Esche Hell', swatch: '#dcc9a8' },
  { key: 'darkOak', label: 'Dunkel gebeizt', swatch: '#463830' },
  { key: 'whiteWash', label: 'Weiß lasiert', swatch: '#eceae2' },
  { key: 'walnut', label: 'Walnuss', swatch: '#7a4d2d' },
]

/** These are the procedural pieces whose mesh uses the corresponding slot. */
export function finishesFor(id: string) {
  if (/^(sofa-|bed-|boxspringbett$|chair-dining$|essstuhl-[1-4]$)/.test(id)) return UPHOLSTERY_SLOTS
  if (/^(table-dining-|table-coffee$|table-side$|tv-stand$|tv-lowboard$|shoe-rack$)/.test(id)) return WOOD_SLOTS
  return []
}
