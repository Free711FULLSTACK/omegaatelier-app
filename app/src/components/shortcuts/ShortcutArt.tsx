/** Original Omega linework. Decorative artwork, never a live device indicator. */
export function ShortcutGlyph({kind='atelier'}:{kind?:string}) {
 const paths:Record<string,string>={
  'action-button':'M7 5h10v22H7z M10 9h4 M11 23h2 M22 11h5m-2.5-2.5V14 M22 20h5',
  atelier:'M4 27V12L16 4l12 8v15H4z M11 27V16h10v11 M4 12h24',
  projekte:'M4 7h12v8h-5v12H4z M20 7h8v20H15v-8h5z',
  profil:'M5 10l11-6 11 6v14l-11 5-11-5V10z M5 10l11 6 11-6 M16 16v13 M9 21l7 3 7-3',
  geraete:'M16 4v5 M7.5 8l3.5 3.5 M24.5 8L21 11.5 M4 17h5 M23 17h5 M8 25l3.5-3.5 M24 25l-3.5-3.5 M16 25v4 M12 13h8v8h-8z',
 }
 return <svg className="omega-shortcut-glyph" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]??paths.atelier}/></svg>
}
export function ShortcutArt(){
 return <div className="omega-shortcut-art" aria-hidden="true">
  <div className="omega-shortcut-orbit omega-shortcut-orbit--one"/><div className="omega-shortcut-orbit omega-shortcut-orbit--two"/>
  <div className="omega-shortcut-phone"><span className="omega-shortcut-speaker"/><span className="omega-shortcut-monogram">Ω</span><span className="omega-shortcut-wordmark">ATELIER</span><div className="omega-shortcut-tiles"><ShortcutGlyph kind="profil"/><ShortcutGlyph kind="geraete"/><ShortcutGlyph kind="projekte"/><ShortcutGlyph kind="atelier"/></div><span className="omega-shortcut-home"/></div>
  <span className="omega-shortcut-label omega-shortcut-label--one">01 / SIRI</span><span className="omega-shortcut-label omega-shortcut-label--two">02 / AKTIONSTASTE</span>
 </div>
}
