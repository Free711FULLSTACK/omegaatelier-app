export type SettingValue = string | number | boolean
export type Choice = { kind: 'enum' | 'value' | 'bool' | 'trigger' | 'map'; options?: (string | number)[] }
export interface DeviceData { controls: Record<string, Choice>; values: Record<string, SettingValue>; metrics: Record<string, string | number> }

export const settings = {
  fan: 'Saugstufe', water: 'Wischwasser', work: 'Reinigungsart', passes: 'Durchgänge',
  y_mop: 'Y-Wischen', vibration: 'Wischvibration', boost: 'Automatische Saugkraftverstärkung',
  no_mop: 'Nicht-wischen-Zonen', auto_empty: 'Automatische Staubentleerung', volume: 'Lautstärke',
  language: 'Sprache', dnd: 'Nicht stören', child_lock: 'Kindersicherung', resume_after: 'Reinigung nach Unterbrechung fortsetzen',
  request: 'Kartendaten anfordern', mapping: 'Schnellkartierung starten', empty: 'Staubbehälter jetzt leeren',
  reset_side: 'Seitenbürste zurücksetzen', reset_main: 'Hauptbürste zurücksetzen',
  reset_filter: 'Filter zurücksetzen', reset_mop: 'Wischmopp zurücksetzen',
} as const
const names: Record<string,string> = {
  gentle:'Leise',quiet:'Leise',normal:'Normal',strong:'Stark',max:'Turbo',closed:'Aus',low:'Niedrig',middle:'Mittel',high:'Hoch',
  both_work:'Saugen und wischen',only_sweep:'Nur saugen',only_mop:'Nur wischen',avoid:'Umfahren',vacuum_without_mopping:'Nur saugen',
  get_map:'Karte',get_path:'Fahrspur',get_both:'Karte und Fahrspur',none:'Nicht eingesetzt',installed:'Eingesetzt',
  chinese_simplified:'Chinesisch (vereinfacht)',chinese_traditional:'Chinesisch (traditionell)',russian:'Russisch',korean:'Koreanisch',
  portuguese:'Portugiesisch',japanese:'Japanisch',dutch:'Niederländisch',polish:'Polnisch',turkish:'Türkisch',slovenian:'Slowenisch',norwegian:'Norwegisch',
  estonian:'Estnisch',malay:'Malaiisch',slovak:'Slowakisch',romanian:'Rumänisch',vietnamese:'Vietnamesisch',swedish:'Schwedisch',hungarian:'Ungarisch',
  czech:'Tschechisch',lithanian:'Litauisch',ukrainian:'Ukrainisch',
  german:'Deutsch',english:'Englisch',french:'Französisch',spanish:'Spanisch',italian:'Italienisch',swiss_german:'Schweizerdeutsch',austrian_german:'Österreichisches Deutsch',
}
export function labelValue(key: string, value: SettingValue) {
  if (key === 'auto_empty') return value === 1 ? 'Nach jeder Reinigung' : 'Nie'
  if (key === 'volume') return value + ' %'
  if (typeof value === 'boolean') return value ? 'Ein' : 'Aus'
  return names[String(value)] ?? String(value).replaceAll('_',' ')
}
export const basic = {start:'Gesamtwohnung reinigen',stop:'Reinigung stoppen',pause:'Reinigung pausieren',resume:'Reinigung fortsetzen',home:'Zur Ladestation',locate:'Roboter suchen'}
export type Basic = keyof typeof basic
export type TargetMode = 'rooms' | 'spot' | 'zone'
export type Intent = { action: string; value?: SettingValue; roomNames?: string[] }
export const normalize = (s: string) => s.toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim()
export function understand(input: string, data: DeviceData): Intent | null {
  const q = normalize(input).replace(/^(?:hey )?dustin[ ]+/, '').replace(/^bitte /, '').replace(/ bitte$/, '')
    .replace(/^(?:schalte|stelle|stell|setze) (?:die |das |den )?/, '')
    .replace(/ (?:einschalten|aktivieren|anschalten)$/, ' ein')
    .replace(/ (?:ausschalten|deaktivieren|abschalten)$/, ' aus')
    .replace(/ prozent$/, '').replace(/^(\d+) durchgaenge$/, 'durchgaenge $1')
  if (q === 'wischen aus' && data.controls.water?.options?.includes('closed')) return {action:'water',value:'closed'}
  if (!q || /\b(oder|vielleicht|falls|kein|keine|keinen)\b/.test(q)) return null
  const exact: Record<string,string[]> = {
    drive_forward:['vor','vorwaerts','fahre vorwaerts'],drive_backward:['zurueck','rueckwaerts','fahre rueckwaerts'],drive_turn_left:['links','drehe links'],drive_turn_right:['rechts','drehe rechts'],
    start:['start','reinigung starten','wohnung reinigen','starte die reinigung'],stop:['stopp','stop','reinigung stoppen','stoppe die reinigung'],pause:['pause','reinigung pausieren'],
    resume:['fortsetzen','reinigung fortsetzen','weiter reinigen'],home:['zur station','zurueck zur station','zur ladestation','zur station schicken','fahre zur ladestation','fahr zur station'],
    locate:['roboter suchen','dustin suchen','roboter finden'],status:['status','akku','akkustand','wartung','fehler','status abfragen','wie ist der akkustand','wie voll ist der akku','ladezustand','gereinigte flaeche','reinigungszeit','gesamtstatistik','mopp status','wartungsintervalle'],
    rooms:['raeume reinigen','ausgewaehlte raeume'],spot:['punktreinigung','punkt reinigen'],zone:['bereich reinigen','zonenreinigung'],
    empty:['staubbehaelter leeren','staubbehaelter entleeren','jetzt entleeren'],mapping:['schnelle kartierung','schnellkartierung starten'],
  }
  for (const [key,label] of Object.entries({...basic,...settings})) {
    if (normalize(label) === q && (key in basic || data.controls[key]?.kind === 'trigger')) return {action:key,value:true}
  }
  for (const [action, words] of Object.entries(exact)) if (words.includes(q)) return {action,value:true}
  for (const [key, control] of Object.entries(data.controls)) {
    const title = settings[key as keyof typeof settings]
    if (!title) continue
    for (const value of control.kind === 'bool' ? [true,false] : control.options ?? []) {
      const name = normalize(labelValue(key,value)), titleKey=normalize(title)
      if ([titleKey+' '+name,titleKey+' auf '+name,titleKey+' '+name+' stellen'].includes(q)
        || (['fan','work'].includes(key) && q === name)) return {action:key,value}
    }
  }
  return null
}
