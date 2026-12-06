/**
 * Prüft den Übergang 2D → 3D (lib/viewMorph): Start deckt den 2D-Ausschnitt,
 * Ende trifft die Puppenhaus-Pose exakt, die Bahn springt nicht.
 * `npm run verify:viewmorph`
 */
import { MORPH_START_FOV, morphPose, morphStartFromViewport, type MorphSpec } from '../src/lib/viewMorph'

let fail = 0
const ok = (c: boolean, m: string) => { if (!c) { fail++; console.error('✗', m) } else console.log('✓', m) }
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps

const size = { width: 1280, height: 800 }
const vp = { zoom: 0.5, offsetX: 100, offsetY: 80 }
const s = morphStartFromViewport(vp, size)
ok(near(s.visH, 16), `sichtbare Höhe 16 m (ist ${s.visH})`)
ok(near(s.target.x, 10.8) && near(s.target.z, 6.4), `Planmitte (${s.target.x}, ${s.target.z})`)

const spec: MorphSpec = {
  startTarget: s.target, startVisH: s.visH,
  endTarget: { x: 6, y: 0.2, z: 5 }, endPos: { x: 18, y: 14, z: 20 }, endFov: 38,
}
const p0 = morphPose(spec, 0)
ok(near(p0.fov, MORPH_START_FOV), 'Startobjektiv 6°')
const vis0 = 2 * p0.radius * Math.tan((p0.fov * Math.PI) / 360)
ok(near(vis0, s.visH, 1e-2), `Start zeigt exakt den 2D-Ausschnitt (${vis0.toFixed(3)} m)`)
ok(Math.hypot(p0.pos.x - p0.target.x, p0.pos.z - p0.target.z) < 0.01 * p0.radius, 'Start senkrecht von oben')
ok(p0.pos.z >= p0.target.z, 'Bildoben = −Z wie im Plan')

const p1 = morphPose(spec, 1)
ok(near(p1.pos.x, 18, 1e-2) && near(p1.pos.y, 14, 1e-2) && near(p1.pos.z, 20, 1e-2), `Ende = Puppenhaus-Pose (${p1.pos.x.toFixed(2)}, ${p1.pos.y.toFixed(2)}, ${p1.pos.z.toFixed(2)})`)
ok(near(p1.fov, 38, 1e-2), 'Endobjektiv 38°')

// Stetigkeit: kein Bild springt mehr als 6 % der Startdistanz
let prev = p0, worst = 0
for (let i = 1; i <= 120; i++) {
  const p = morphPose(spec, i / 120)
  worst = Math.max(worst, Math.hypot(p.pos.x - prev.pos.x, p.pos.y - prev.pos.y, p.pos.z - prev.pos.z) / p0.radius)
  prev = p
}
ok(worst < 0.06, `größter Bildsprung ${(worst * 100).toFixed(2)} % der Startdistanz`)

if (fail) { console.error(`${fail} Prüfung(en) fehlgeschlagen`); process.exit(1) }
console.log('viewMorph ok')
