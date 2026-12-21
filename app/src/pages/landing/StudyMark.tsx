/** A plan, an electrical symbol, the travel path and the parcel survey. */
const drawings=[
  'M4 28V4H28V28H20M12 28H4M12 28V20A8 8 0 0 1 20 28M4 12H17V4M28 15H23',
  'M11 28H21M13 25V20A9 9 0 1 1 19 20V25M16 20V12M12 13L16 17L20 13M2 14H4M28 14H30',
  'M4 6H21A3 3 0 0 1 21 12H7A3 3 0 0 0 7 18H14M12 24H4M27 23A6 6 0 1 0 15 23A6 6 0 1 0 27 23M21 21H23',
  'M2 9L18 3L30 12L27 25L12 29L6 21ZM10 13L20 9L23 18L13 22ZM4 29L29 21M25 4L29 3L30 7',
]
export function StudyMark({index}:{index:number}){
  return <svg viewBox="0 0 32 32" width="27" height="27" aria-hidden fill="none" stroke="currentColor"
    strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
    <path d={drawings[index]} pathLength="1"/>
  </svg>
}
