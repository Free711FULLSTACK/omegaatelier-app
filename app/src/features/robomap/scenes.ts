/**
 * scenes.ts — Licht-Szenen über Apple-Kurzbefehle (Runde 18, Claude).
 *
 * Die Govee-Kurzbefehle laufen nur dort, wo die Govee-App installiert ist (iPhone/iPad);
 * auf dem Mac zeigen sie „0 Aktionen“. Deshalb kein Server-Aufruf, sondern Apples
 * Link-Schema: Tippen öffnet die Kurzbefehle-App und führt den Befehl aus.
 * Namen müssen exakt wie in der Kurzbefehle-App heißen.
 */
export interface LightScene { name: string; label: string; icon: 'tv' | 'moon' | 'off' }

export const LIGHT_SCENES: LightScene[] = [
  { name: 'Fernsehen schauen', label: 'Fernsehen', icon: 'tv' },
  { name: 'Schlafenszeit', label: 'Schlafenszeit', icon: 'moon' },
  { name: 'Schlafzimmer aus', label: 'Schlafzimmer aus', icon: 'off' },
]

export const sceneUrl = (name: string) => 'shortcuts://run-shortcut?name=' + encodeURIComponent(name)
export const canRunShortcuts = () => typeof navigator !== 'undefined' && /iPhone|iPad|Macintosh/.test(navigator.userAgent)
