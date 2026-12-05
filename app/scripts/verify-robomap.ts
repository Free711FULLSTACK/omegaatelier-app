/**
 * verify-robomap — Probelauf der Saugroboter-Karte gegen alle Vorlagen (Claude, Runde 10).
 *   npx vite-node scripts/verify-robomap.ts [vorlage]
 */
import { TEMPLATES } from '../src/data/templates'
import { buildRoboSim } from '../src/features/robomap/model'

const only = process.argv[2]
for (const tpl of TEMPLATES) {
  if (only && tpl.id !== only) continue
  const doc = tpl.build()
  for (const floor of doc.floors) {
    const t0 = performance.now()
    try {
      const sim = buildRoboSim(floor, doc.title)
      const ms = performance.now() - t0
      const T = sim.T
      console.log(`\n■ ${tpl.id} · ${floor.name} — ${ms.toFixed(0)} ms · Raster ${sim.grid.w}×${sim.grid.h} · ${sim.n} Schlüsselbilder · Weg ${sim.pathLen.toFixed(0)} m`)
      console.log(`  Zeit: Kartierung ${(T.mapEnd / 60).toFixed(1)} min · Reinigung bis ${(T.cleanEnd / 60).toFixed(1)} min · angedockt ${(T.returnEnd / 60).toFixed(1)} min · Akku ${sim.kb[sim.n - 1].toFixed(0)} %`)
      console.log(`  Station ${sim.dock.c.x.toFixed(0)},${sim.dock.c.y.toFixed(0)} n=${sim.dock.n.x.toFixed(2)},${sim.dock.n.y.toFixed(2)} · Sperrzone ${sim.nogo ? sim.nogo.c.x.toFixed(0) + ',' + sim.nogo.c.y.toFixed(0) : '—'} · Hindernisse ${sim.obstacles.map((o) => o.label + '@' + o.p.x.toFixed(0) + ',' + o.p.y.toFixed(0) + (Number.isFinite(o.detectT) ? ' t' + o.detectT.toFixed(0) : ' nie')).join(' | ')}`)
      console.log(`  Staub ${sim.dust.n} (aufgesaugt ${Array.from(sim.dust.collect).filter((c) => c < 1e8).length}) · Bahnen ${sim.stats.lanes} · Ränder ${sim.stats.edges} · LiDAR-Kanten ${sim.segs.length} · Ereignisse ${sim.events.length}`)
      for (const r of sim.rooms) console.log(`   ${r.order ? String(r.order).padStart(2) : ' –'} ${r.name.padEnd(18)} ${r.area.toFixed(1).padStart(5)} m²  s ${r.sStart.toFixed(0)}–${r.sEnd.toFixed(0)} m  t ${(r.tStart / 60).toFixed(1)}–${(r.tEnd / 60).toFixed(1)} min  sicht ${r.reveal.toFixed(2)}${r.skipped ? '  ✗ ' + r.skipped : ''}`)
    } catch (e) {
      console.log(`\n■ ${tpl.id} · ${floor.name} — ${(e as Error).message}`)
    }
  }
}
