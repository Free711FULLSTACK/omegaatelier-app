const drawings = {
  '': 'M3 19V9l9-6 9 6v10h-6v-7H9v7z',
  entwuerfe: 'M3 5h8v6H8v9H3z M14 5h7v15H11v-6h3z',
  erstellen: 'M4 20l5-1 12-12-4-4L5 15z M14 6l4 4 M3 22h18',
  ki: 'M3 17l5-7 4 5 3-3 6 7H3z M16 4v5m-2.5-2.5h5',
  'smart-home': 'M3 19V9l9-6 9 6v10H3z M7 12q5-4 10 0 M9.5 14.5q2.5-2 5 0 M12 17v.1',
  erkunden: 'M12 2l9 9-9 11L3 11z M9 15l2-6 4-2-2 6z',
  galerie: 'M3 4H21V20H3Z M3 16L8 10L13 15L16 12L21 17 M15 8a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  nachrichten: 'M3 4h18v13H9l-6 4z M7 9h10m-10 4h6',
  profil: 'M4 21v-3a8 8 0 0 1 16 0v3 M12 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  ideen: 'M5 3h14v18l-7-5-7 5z M9 7h6',
  suche: 'M4 5h11v11H4z M15 16l6 5 M7 8h4',
  benachrichtigungen: 'M4 17h16l-3-4V9a5 5 0 0 0-10 0v4z M10 20h4',
} as const

export function AtelierNavIcon({ section }: { section: keyof typeof drawings }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={drawings[section]} />
  </svg>
}
