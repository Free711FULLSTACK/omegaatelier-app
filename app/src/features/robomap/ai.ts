/**
 * robomap/ai.ts — KI-Modus für den Saugroboter (Claude, Runde 11).
 *
 * Aus einem Auftrag in Alltagssprache („Nach dem Kochen Küche gründlich wischen,
 * Schlafzimmer leise, Bad zuletzt“) und den Räumen des Grundrisses entsteht ein
 * benutzerdefinierter Reinigungsplan: je Raum Saugkraft, Wasser, Durchgänge,
 * Y-Wischen, Auslassen und die Reihenfolge — jeweils mit Begründung.
 * Läuft vollständig lokal (Regeln + Raumarten), kein Cloud-Dienst.
 */
import { normPlan, FAN_DE, WATER_DE, WORK_DE, type CleanPlan, type Fan, type Water, type Work, type RoomRule } from './model'

export interface KiRoom { id: string; name: string; area: number; carpet: boolean }
export interface KiResult {
  plan: CleanPlan
  /** je Raum-Id: Begründungen in der Reihenfolge, in der sie wirken */
  notes: Record<string, string[]>
  summary: string[]
  /** Teile des Auftrags, die keiner Regel zugeordnet werden konnten */
  unclear: string[]
  label: string
}

export const KI_PRESETS: Array<{ id: string; label: string; prompt: string }> = [
  { id: 'auto', label: 'KI-Vorschlag', prompt: '' },
  { id: 'kochen', label: 'Nach dem Kochen', prompt: 'Nach dem Kochen: Küche gründlich wischen, Essbereich Krümel saugen' },
  { id: 'besuch', label: 'Besuch kommt', prompt: 'Besuch kommt gleich – zuerst Flur und Wohnraum, alles gründlich' },
  { id: 'nacht', label: 'Leise (Nacht)', prompt: 'Nachts leise, Schlafzimmer auslassen' },
  { id: 'tier', label: 'Tierhaare', prompt: 'Tierhaare überall – maximal saugen, Teppiche zweimal' },
  { id: 'schnell', label: 'Schnell', prompt: 'Schnell, nur saugen, einmal' },
  { id: 'regen', label: 'Regenwetter', prompt: 'Draußen Matsch – Flur nass wischen, zweimal, zuerst' },
  { id: 'ultra', label: 'Volle Kraft', prompt: 'Alles geben: maximal saugen, viel Wasser, Y-Wischen, zweimal' },
]

type Cat = 'kueche' | 'bad' | 'schlaf' | 'ess' | 'wohn' | 'flur' | 'buero' | 'kind' | 'gast' | 'abstell' | 'other'
const CAT_OF_NAME: Array<[Cat, RegExp]> = [
  ['bad', /bad|dusch|wc|toilet|gäste-?wc/],
  ['kueche', /k(ü|ue)che|koch|kitchen/],
  ['ess', /ess(bereich|zimmer|ecke|platz)?\b|dining/],
  ['wohn', /wohn|living|lounge/],
  ['schlaf', /schlaf|eltern|bedroom/],
  ['flur', /flur|diele|eingang|gang|garderobe|entr/],
  ['buero', /b(ü|ue)ro|arbeit|office|studio/],
  ['kind', /kind/],
  ['gast', /gast|gäste/],
  ['abstell', /abstell|hauswirt|technik|vorrat/],
]
export function catOf(name: string): Cat {
  const n = name.toLowerCase()
  for (const [c, re] of CAT_OF_NAME) if (re.test(n)) return c
  return 'other'
}
/** Wörter, mit denen ein Raum im Auftrag gemeint sein kann */
const SYN: Record<Cat, RegExp> = {
  kueche: /\bk(ü|ue)che\b|\bkochinsel\b|\bkochfeld\b|\bk(ü|ue)chenzeile\b|\bherd\b/,
  bad: /\bbad\b|\bbadezimmer\b|\bdusche\b|\bwc\b|\bklo\b|\btoilette\b/,
  schlaf: /\bschlafzimmer\b|\bschlafraum\b|\bunterm bett\b|\bam bett\b|\bbett\b/,
  ess: /\bessbereich\b|\besszimmer\b|\besstisch\b|\bessecke\b|\bessplatz\b|\bunterm tisch\b/,
  wohn: /\bwohnraum\b|\bwohnzimmer\b|\bwohnbereich\b|\bsofa\b|\bcouch\b|\bfernseher\b|\btv\b/,
  flur: /\bflur\b|\bdiele\b|\beingang\b|\bgarderobe\b|\bschuhbank\b/,
  buero: /\bb(ü|ue)ro\b|\barbeitszimmer\b|\bschreibtisch\b/,
  kind: /\bkinderzimmer\b/,
  gast: /\bgästezimmer\b|\bgaestezimmer\b/,
  abstell: /\babstellraum\b|\bhauswirtschaft\b/,
  other: /$^/,
}

const RX = {
  max: /\bmax(imal|imum|imale)?\b|turbo|volle?n? (kraft|power|leistung|pulle)|vollgas|brutal|geisteskrank|ultra|alles geben|eskal/,
  strong: /\bstark|kräftig|kraeftig|gründlich|gruendlich|intensiv|tief(en)?reinig|ordentlich|richtig sauber|krümel|kruemel|\bsand\b|dreck|schmutz|haare|tierhaar|pollen|allerg/,
  gentle: /leise|ruhig|sanft|flüster|fluester|nachts|\bnacht\b|baby|schläft|schlaeft|\beco\b|sparsam|akku sparen/,
  normal: /normal(e|er)? (saug|stufe|kraft)|standard/,
  dry: /trocken|nur (staub)?saug|ohne (wasser|wisch|mopp)|nicht wisch|nicht nass|kein(en)? wasser/,
  high: /viel wasser|sehr nass|\bnass\b|klebrig|flecken|verschütt|verschuett|fettig|\bfett\b|schrubb|gründlich wisch|gruendlich wisch|intensiv wisch|matsch|schlamm/,
  low: /wenig wasser|leicht feucht|nebelfeucht|nur feucht|parkett|holzboden|laminat|empfindlich/,
  mid: /mittel|normal wisch|feucht wisch/,
  mop: /\bwisch(en|t|e)?\b|\bmopp(en)?\b/,
  p3: /(drei|3)\s*(mal|x|×|durchg)|dreimal|dreifach/,
  p2: /(zwei|2)\s*(mal|x|×|durchg)|zweimal|doppelt|nochmal|zweifach|gründlich|gruendlich/,
  p1: /\beinmal\b|\b1\s*(x|×|mal)\b|schnell|kurz\b|zügig|zuegig/,
  yOn: /\by[- ]?(muster|wisch|mopp|modus)|schrubb|tiefen?wisch|gründlich wisch|gruendlich wisch|intensiv wisch/,
  yOff: /ohne y|kein y|normal wisch/,
  skip: /auslass|überspring|ueberspring|weglass|nicht (rein|ins?\b|sauber|putzen|reinigen|machen|fahren|betreten)|\bsperr|\btabu\b|draußen bleiben|draussen bleiben|in ruhe lassen|schläft|schlaeft|pennt/,
  first: /zuerst|zu ?erst|als erstes|zuallererst|anfangen|beginn|starte?n? (mit|im|in)|vorher|als allererstes/,
  last: /zuletzt|als letztes|am ende|zum schluss|zum schluß|danach erst/,
  seq: /\bdann\b|\bdanach\b|anschließend|anschliessend|zuerst|zuletzt|als erstes|als letztes|reihenfolge|am ende|zum schluss/,
}
const CTX: Array<{ id: string; re: RegExp; label: string }> = [
  { id: 'kochen', re: /koch|gekocht|nach dem essen|essen gemacht|gebraten|frittiert|angebrannt/, label: 'Nach dem Kochen' },
  { id: 'besuch', re: /besuch|gäste|gaeste|party|feier|kommen gleich|gleich kommt|date\b/, label: 'Besuch kommt' },
  { id: 'tier', re: /tierhaar|katze|hund|\bfell\b|haustier/, label: 'Tierhaare' },
  { id: 'allerg', re: /allerg|pollen|hausstaub|milben/, label: 'Allergie' },
  { id: 'regen', re: /regen|matsch|schlamm|streusalz|nasse schuhe|winter/, label: 'Regenwetter' },
  { id: 'schlaf', re: /schläft|schlaeft|pennt|mittagsschlaf|schlafend/, label: 'Jemand schläft' },
  { id: 'nacht', re: /nachts|\bnacht\b|spät abends|spaet abends|früh morgens|frueh morgens|\bleise\b/, label: 'Leise' },
  { id: 'schnell', re: /schnell|eilig|\bkurz\b|zügig|zuegig|in \d+ ?min/, label: 'Schnell' },
  { id: 'ultra', re: /geisteskrank|alles geben|volle kraft|\bultra\b|vollgas|eskal/, label: 'Volle Kraft' },
]

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

export function kiPlan(prompt: string, rooms: KiRoom[], base: CleanPlan, opts: { hour?: number } = {}): KiResult {
  const text = norm(prompt)
  const notes: Record<string, string[]> = {}
  for (const r of rooms) notes[r.id] = []
  const rules: Record<string, RoomRule> = {}
  const summary: string[] = []
  const unclear: string[] = []
  const say = (id: string, why: string) => { const n = notes[id]; if (n && !n.includes(why)) n.push(why) }
  const put = (id: string, r: RoomRule, why?: string) => { rules[id] = { ...rules[id], ...r }; if (why) say(id, why) }
  const all = rooms.map((r) => r.id)
  const byId = new Map(rooms.map((r) => [r.id, r] as const))

  /* 1 · Grundlage aus der Raumart (immer) */
  for (const r of rooms) {
    const c = catOf(r.name)
    if (c === 'bad') put(r.id, { fan: 'normal', water: 'high', yMop: true, passes: 1 }, 'Fliesen und Feuchtigkeit: viel Wasser, Y-Wischen')
    else if (c === 'kueche') put(r.id, { fan: 'strong', water: 'high', passes: 2, yMop: false }, 'Krümel und Spritzer: stark saugen, nass wischen, 2 Durchgänge')
    else if (c === 'ess') put(r.id, { fan: 'strong', water: 'middle', passes: 1, yMop: false }, 'Krümel unter dem Tisch: stark saugen')
    else if (c === 'flur') put(r.id, { fan: 'strong', water: 'middle', passes: 1, yMop: false }, 'Straßenschmutz vom Eingang: stark saugen')
    else if (c === 'wohn') put(r.id, { fan: r.carpet ? 'strong' : 'normal', water: r.carpet ? 'low' : 'middle', passes: 1, yMop: false }, r.carpet ? 'Großer Teppich: kräftig saugen, wenig Wasser' : 'Alltag: normal saugen und wischen')
    else if (c === 'schlaf') put(r.id, { fan: 'normal', water: 'low', passes: 1, yMop: false }, 'Vor allem Staub: normal saugen, wenig Wasser')
    else put(r.id, { fan: 'normal', water: 'middle', passes: 1, yMop: false }, 'Standard')
    if (r.carpet) say(r.id, 'Teppich erkannt: Saugkraft-Boost, dort kein Wasser')
  }
  let work: Work = base.work
  const hour = opts.hour ?? new Date().getHours()
  if (!text && (hour >= 22 || hour < 7)) {
    for (const id of all) put(id, { fan: 'gentle' }, 'Nachtruhe: leise Stufe')
    summary.push('Es ist spät: alles auf leise Stufe')
  }

  /* 2 · Arbeitsmodus (vor dem Zerlegen, damit „erst saugen, dann wischen“ zusammenbleibt) */
  let rest = text
  const workRx: Array<[RegExp, Work]> = [
    [/erst (staub)?saug\w*,? (und )?(dann|danach) wisch\w*|saug\w*,? (und )?danach wisch\w*/, 'sweep_then_mop'],
    [/nur wisch\w*/, 'mop'],
    [/(alles |überall |ueberall )?nur (staub)?saug\w*|ohne (zu )?wisch\w*/, 'sweep'],
    [/saug\w* und wisch\w*/, 'both'],
  ]
  for (const [re, w] of workRx) {
    const m = re.exec(rest)
    if (!m) continue
    // „Schlafzimmer nur saugen“ meint den Raum, nicht die ganze Fahrt
    const before = rest.slice(Math.max(0, m.index - 28), m.index)
    if (w === 'sweep' && rooms.some((r) => SYN[catOf(r.name)].test(before) || before.includes(r.name.toLowerCase()))) continue
    work = w; rest = rest.replace(m[0], ' ')
    summary.push('Modus: ' + WORK_DE[w])
    break
  }

  /* 3 · Klauseln: Lage, Räume, Wünsche */
  const mentionsIn = (part: string) => {
    const out: string[] = []
    for (const r of rooms) {
      const own = new RegExp('\\b' + r.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ü/g, '(ü|ue)').replace(/ä/g, '(ä|ae)').replace(/ö/g, '(ö|oe)') + '\\b')
      if (own.test(part) || SYN[catOf(r.name)].test(part)) out.push(r.id)
    }
    const m = /ohne (?:das |den |die |dem )?([a-zäöüß-]+)/.exec(part)
    return { ids: out, without: m ? out.filter((id) => SYN[catOf(byId.get(id)!.name)].test(m[1]) || byId.get(id)!.name.toLowerCase().startsWith(m[1].slice(0, 4))) : [] }
  }
  const carpetRooms = rooms.filter((r) => r.carpet).map((r) => r.id)
  const ofCat = (c: Cat) => rooms.filter((r) => catOf(r.name) === c).map((r) => r.id)
  const ctx: typeof CTX = []
  const firstL: string[] = [], lastL: string[] = [], seqL: string[] = []
  const clauses = rest.split(/[.;\n!?:]|,(?!\d)|\s(?:dann|danach|anschließend|anschliessend)\s|–|—/).map((c) => c.trim()).filter(Boolean)
  // Lage nur aus Teilen ohne Raum („Nach dem Kochen“, „Besuch kommt“); „Schlafzimmer leise“ meint nur den Raum
  for (const cl of clauses) if (!mentionsIn(cl).ids.length) for (const c of CTX) if (c.re.test(cl) && !ctx.includes(c)) ctx.push(c)
  for (const c of ctx) {
    if (c.id === 'kochen') {
      for (const id of ofCat('kueche')) put(id, { fan: 'strong', water: 'high', passes: 2, yMop: true }, 'Nach dem Kochen: Fett und Spritzer – nass, Y-Wischen, 2×')
      for (const id of ofCat('ess')) put(id, { fan: 'strong', water: 'middle' }, 'Nach dem Essen: Krümel – stark saugen')
    } else if (c.id === 'besuch') {
      for (const id of all) put(id, { fan: 'strong' }, 'Besuch: überall kräftig')
      for (const id of [...ofCat('flur'), ...ofCat('wohn')]) put(id, { passes: 2 }, 'Besuch sieht das zuerst: 2 Durchgänge')
    } else if (c.id === 'tier') {
      for (const id of all) put(id, { fan: 'max' }, 'Tierhaare: maximale Saugkraft')
      for (const id of carpetRooms) put(id, { passes: 2 }, 'Haare im Teppich: 2 Durchgänge')
    } else if (c.id === 'allerg') {
      for (const id of all) put(id, { fan: 'max', passes: 2 }, 'Allergie: maximal saugen, 2 Durchgänge')
    } else if (c.id === 'regen') {
      for (const id of ofCat('flur')) put(id, { fan: 'strong', water: 'high', passes: 2 }, 'Matsch von draußen: nass wischen, 2×')
    } else if (c.id === 'schlaf') {
      for (const id of ofCat('schlaf')) put(id, { skip: true }, 'Hier schläft jemand: auslassen')
      for (const id of all) put(id, { fan: 'gentle' }, 'Jemand schläft: leise Stufe')
    } else if (c.id === 'nacht') {
      for (const id of all) put(id, { fan: 'gentle' }, 'Leise gewünscht: sanfte Stufe')
    } else if (c.id === 'schnell') {
      for (const id of all) put(id, { passes: 1, yMop: false }, 'Schnell: ein Durchgang, kein Y-Muster')
      if (!RX.mop.test(text) && work === base.work) work = 'sweep'
    } else if (c.id === 'ultra') {
      for (const id of all) put(id, { fan: 'max', water: 'high', yMop: true, passes: 2 }, 'Volle Kraft: Max, viel Wasser, Y-Wischen, 2×')
    }
  }
  if (ctx.length) summary.push('Lage: ' + ctx.map((c) => c.label).join(' · '))

  const WATER_RANK: Record<Water, number> = { closed: 0, low: 1, middle: 2, high: 3 }
  let prev: string[] = []
  for (const cl of clauses) {
    const parts = cl.split(/\s(?:und|sowie|plus)\s/)
    let carry: string[] = [], last: string[] = []
    const clauseIds = mentionsIn(cl).ids
    const onlyClause = /\bnur\b/.test(cl) && clauseIds.length > 0 && !/nur (staub)?saug|nur wisch/.test(cl)
    for (const part of parts) {
      const { ids, without } = mentionsIn(part)
      for (const id of ids) if (!seqL.includes(id)) seqL.push(id)
      const isCtx = !ids.length && CTX.some((c) => c.re.test(part))
      const a: RoomRule = {}
      const why: string[] = []
      let wantMop = false
      if (!isCtx) {
        if (RX.max.test(part)) { a.fan = 'max'; why.push('maximal saugen') }
        else if (RX.gentle.test(part)) { a.fan = 'gentle'; why.push('leise') }
        else if (RX.strong.test(part) && (/saug/.test(part) || !/wisch/.test(part))) { a.fan = 'strong'; why.push('kräftig saugen') }
        else if (RX.normal.test(part)) { a.fan = 'normal'; why.push('normale Saugkraft') }
        if (RX.dry.test(part)) { a.water = 'closed'; why.push('trocken') }
        else if (RX.high.test(part)) { a.water = 'high'; why.push('viel Wasser') }
        else if (RX.low.test(part)) { a.water = 'low'; why.push('wenig Wasser') }
        else if (RX.mid.test(part)) { a.water = 'middle'; why.push('mittlere Wassermenge') }
        else if (RX.mop.test(part) && !/nicht wisch|ohne wisch/.test(part)) { wantMop = true; why.push('wischen') }
        if (RX.p3.test(part)) { a.passes = 3; why.push('3 Durchgänge') }
        else if (RX.p2.test(part)) { a.passes = 2; why.push('2 Durchgänge') }
        else if (RX.p1.test(part)) { a.passes = 1; why.push('ein Durchgang') }
        if (RX.yOff.test(part)) { a.yMop = false; why.push('ohne Y-Muster') }
        else if (RX.yOn.test(part)) { a.yMop = true; why.push('Y-Wischen') }
      }
      const isSkip = !isCtx && ((RX.skip.test(part) && !RX.dry.test(part)) || without.length > 0)
      const only = onlyClause && ids.length > 0
      const isFirst = RX.first.test(part), isLast = RX.last.test(part)
      const any = Object.keys(a).length > 0 || wantMop || isSkip || isFirst || isLast || only
      if (!any) { if (ids.length) carry.push(...ids); else if (part.length > 2 && !isCtx) unclear.push(part); continue }
      const explicitAll = /\balle(s|n)?\b|überall|ueberall|ganze wohnung|komplett|jeden raum/.test(part)
      let targets = without.length ? without
        : ids.length ? [...carry, ...ids]
        : carry.length ? carry
        : last.length ? last
        : explicitAll ? all
        : /teppich/.test(part) && carpetRooms.length ? carpetRooms
        : !clauseIds.length && prev.length ? prev
        : all
      if (isSkip && !without.length && !ids.length && !carry.length && !last.length) targets = []
      carry = []
      for (const id of targets) {
        if (Object.keys(a).length) put(id, a, 'Auftrag: ' + why.join(', '))
        if (wantMop) {
          const cur = rules[id]?.water ?? 'closed'
          if (WATER_RANK[cur] < 2 && !a.water) put(id, { water: 'middle' }, 'Auftrag: wischen')
          else say(id, 'Auftrag: wischen (Wassermenge bleibt)')
        }
        if (isSkip) put(id, { skip: true }, 'Auftrag: auslassen')
        if (isFirst && !firstL.includes(id)) firstL.push(id)
        if (isLast && !lastL.includes(id)) lastL.push(id)
      }
      last = targets === all ? [] : targets
      if (targets !== all && targets.length) prev = targets
    }
    if (carry.length) { for (const id of carry) if (!seqL.includes(id)) seqL.push(id); prev = carry }
    if (onlyClause) for (const id of all) if (!clauseIds.includes(id) && !rules[id]?.skip) put(id, { skip: true }, 'Auftrag: nur ' + clauseIds.map((x) => byId.get(x)!.name).join(' und '))
  }

  /* 4 · Reihenfolge */
  let order: string[] = []
  const seqWords = RX.seq.test(text) && seqL.length >= 2
  if (firstL.length || lastL.length || seqWords) {
    const baseOrder = base.order.length ? base.order.filter((id) => byId.has(id)) : all
    const mid = seqWords ? seqL.filter((id) => !firstL.includes(id) && !lastL.includes(id)) : []
    const restO = baseOrder.filter((id) => !firstL.includes(id) && !lastL.includes(id) && !mid.includes(id))
    order = [...firstL, ...mid, ...restO, ...lastL]
    summary.push('Reihenfolge: ' + order.filter((id) => !rules[id]?.skip).map((id) => byId.get(id)!.name).join(' → '))
  } else if (base.order.length) order = base.order.slice()

  const label = ctx.length ? 'KI · ' + ctx[0].label : text ? 'KI · Auftrag' : 'KI · Vorschlag'
  const plan = normPlan({ ...base, custom: true, work, rooms: rules, order, label })
  const skipped = rooms.filter((r) => plan.rooms[r.id]?.skip).map((r) => r.name)
  summary.unshift(`${WORK_DE[plan.work]} · ${rooms.length - skipped.length} von ${rooms.length} Räumen${skipped.length ? ' · ohne ' + skipped.join(', ') : ''}`)
  if (unclear.length) summary.push('Nicht zugeordnet: „' + unclear.slice(0, 3).join('“, „') + '“')
  return { plan, notes, summary, unclear, label }
}

/** Kurztext der Einstellungen eines Raums, z. B. „Stark · Wasser Hoch · 2× · Y“ */
export function setText(r: { fan: Fan; water: Water; passes: number; yMop: boolean }) {
  return `${FAN_DE[r.fan]} · Wasser ${WATER_DE[r.water]} · ${r.passes}×${r.yMop ? ' · Y' : ''}`
}
