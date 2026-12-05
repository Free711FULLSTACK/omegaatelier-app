/**
 * Prüft die Auswertung der Tuya-Laserspur (pathKind.ts) mit erfundenen Daten:
 * Transferkennung im untersten Bit von y, Sicherung bei ungekennzeichneten Spuren,
 * Teilen in Saugstrecken. Aufruf: npm run verify:robopath
 */
import { cleanStretches, JUMP_CM, transferMask } from '../src/features/robomap/pathKind'

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' – ' + detail : ''}`)
  if (!ok) failed++
}

const origin: [number, number] = [850, 1020]
// Rohwerte wie im Roboter: gerade = Saugpunkt, ungerade y = Transfer. Pixel = (Roh + Ursprung) / 10
const px = (rx: number, ry: number): [number, number] => [(rx + origin[0]) / 10, (ry + origin[1]) / 10]

// 1) gekennzeichnete Spur: 30 Saugpunkte, 10 Transferpunkte diagonal, 30 Saugpunkte
const typed: Array<[number, number]> = []
for (let i = 0; i < 30; i++) typed.push(px(100 + i * 4, 200))
for (let i = 0; i < 10; i++) typed.push(px(220 + i * 20, 201 - i * 20))
for (let i = 0; i < 30; i++) typed.push(px(420 + i * 4, 400))
const m1 = transferMask(typed, origin)
check('Transferpunkte erkannt', m1.slice(30, 40).every((v) => v === 1), `${m1.slice(30, 40).join('')}`)
check('Saugpunkte frei', m1.slice(0, 30).every((v) => v === 0) && m1.slice(40).every((v) => v === 0))

// 2) Gleitkomma wie aus der Bridge (eine Nachkommastelle, Ursprung mit Nachkommaanteil)
const o2: [number, number] = [-1234, 567]
const f2: Array<[number, number]> = [...Array(40)].map((_, i) => [Math.round(((i * 6) + o2[0]) / 10 * 10) / 10, Math.round(((i < 20 ? 300 : 301) + o2[1]) / 10 * 10) / 10])
const m2 = transferMask(f2, o2)
check('negativer Ursprung, Rundung', m2.slice(0, 20).every((v) => v === 0) && m2.slice(20).every((v) => v === 1))

// 3) ungekennzeichnete Spur (Bits zufällig) bleibt unverändert
let seed = 7
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const noisy: Array<[number, number]> = [...Array(200)].map((_, i) => px(i * 3, Math.floor(rnd() * 1000)))
check('ungekennzeichnete Spur nicht markiert', transferMask(noisy, origin).every((v) => v === 0))

// 4) ohne Ursprung oder zu kurz: nichts markieren
check('ohne Ursprung', transferMask(typed, null).every((v) => v === 0))
check('kurze Spur', transferMask(typed.slice(0, 10), origin).every((v) => v === 0))

// 5) Saugstrecken: Transfer und Sprung trennen
const res = 5, maxStep = JUMP_CM / res
const parts = cleanStretches(typed, origin, maxStep)
check('zwei Saugstrecken', parts.length === 2, `${parts.map((p) => p.length).join('+')}`)
const jumpy: Array<[number, number]> = [...typed.slice(0, 30)]
jumpy.push(px(100 + 29 * 4 + 600, 200)) // 60 Pixel weiter: Sprung
for (let i = 1; i < 25; i++) jumpy.push(px(100 + 29 * 4 + 600 + i * 4, 200))
check('Sprung trennt', cleanStretches(jumpy, origin, maxStep).length === 2)

if (failed) { console.error(`${failed} Prüfung(en) fehlgeschlagen`); process.exit(1) }
console.log('Spurauswertung in Ordnung')
