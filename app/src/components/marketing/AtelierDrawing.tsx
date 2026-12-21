import { useId } from 'react'

/** Architectural line studies for the public page headers. The construction
 * lines settle first, followed by the perimeter, joinery and shaded planes. */
export function AtelierDrawing({ plan }: { plan: boolean }) {
  const hatch = useId()
  return <svg viewBox="0 0 500 352" className="oa-study-drawing" fill="none" stroke="currentColor"
    strokeLinejoin="round" aria-hidden="true">
    <defs>
      <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse">
        <path d="M1 0v6" stroke="#87673b" opacity=".6" strokeWidth="1.25"/>
      </pattern>
    </defs>
    {plan ? <>
      <g className="oa-study-guides" strokeWidth=".8">
        <path d="M28 52H472M28 303H472M52 29V328M443 29V328M282 27V330M27 180H470" strokeDasharray="5 6"/>
        <path d="M52 32H443M31 52V303M47 37l10-10m220 10 10-10m151 10 10-10M26 57l10-10m-10 138 10-10m-10 133 10-10"/>
      </g>
      <g className="oa-study-planes" stroke="none">
        <path d="M52 52H282V303H52z" fill="#d2bd962e"/>
        <path d="M282 52H443V180H282z" fill="#adc4b74f"/>
        <path d="M282 180H443V303H282z" fill={`url(#${hatch})`}/>
      </g>
      <path className="oa-study-ink" pathLength="1" strokeWidth="5"
        d="M102 303H52V52H443V180H282M282 211V138M282 97V52M282 267V303H229M168 303H132M443 180V303H282M116 52V129H52M116 129V104"/>
      <path className="oa-study-detail" pathLength="1" strokeWidth="1.5"
        d="M282 97H241Q241 138 282 138M282 211H226Q226 267 282 267M102 303V273Q132 273 132 303M168 300H229M168 306H229M284 267V211M280 267V211M74 162V254H110V162ZM81 162V254M81 208H110M145 179V237H178V179ZM215 52V139H252M221 58V102H247V58ZM220 110H243M309 56V148H418V56H309M309 83H418M322 62H356V76H322ZM370 62H405V76H370ZM309 92H418M60 60H107V78H60Z"/>
      <g className="oa-study-planes" fill="#819686" stroke="#425c51">
        <circle cx="394" cy="216" r="20"/><circle cx="412" cy="245" r="13"/><circle cx="378" cy="240" r="10"/>
      </g>
    </> : <>
      <g className="oa-study-guides" strokeWidth=".75">
        <path d="M18 275H483M38 179H467M57 99H342M75 48V310M303 56V294M402 148V299" strokeDasharray="7 5"/>
        <path d="M50 99V275M45 104l10-10m-10 90 10-10m-10 106 10-10M75 300H402M70 305l10-10m218 10 10-10m89 10 10-10"/>
      </g>
      <g className="oa-study-planes" stroke="none">
        <circle cx="367" cy="86" r="41" fill="#e9c687"/>
        <path d="M75 99H303V179H75zM75 190H402V275H75z" fill="#b9c9bf" opacity=".45"/>
        <path d="M209 99H303V179H209zM306 190H402V275H306z" fill={`url(#${hatch})`}/>
        <path d="M303 99L346 128V179H303zM402 179L445 205V259L402 275z" fill="#68796f"/>
        <path d="M75 190H306L329 212H75Z" fill="#4a574d" opacity=".18"/>
      </g>
      <path className="oa-study-ink" pathLength="1" strokeWidth="2"
        d="M28 275H468M75 275V99H303L346 128V179M303 99V179M60 179H402L445 205V259L402 275V179M60 179V190H402M306 190V275M209 99V179"/>
      <path className="oa-study-detail" pathLength="1" strokeWidth="1.2"
        d="M82 179V108H209M124 108V179M166 108V179M82 190V275M132 190V275M181 190V275M229 190V275M271 190V275M284 190V275M303 108L346 134M402 190L445 212M422 222V240L432 239V224ZM91 259V242H120V259M103 242V230M151 273L202 217H181M210 273V250H263V273M219 250V240H252V250"/>
      <path className="oa-study-detail" pathLength="1" stroke="#68796f" strokeWidth="1.4"
        d="M465 274V184M465 223L450 202M465 200L478 182M465 185L456 173M465 210C422 224 422 165 447 162C445 129 492 136 484 169C510 190 489 211 465 210Z"/>
    </>}
  </svg>
}
