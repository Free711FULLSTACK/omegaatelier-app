import { useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useModalA11y } from '@/ui/useModalA11y'
export function AtelierDialog({title, close, children, wide=false, variant}:{title:string;close:()=>void;children:ReactNode;wide?:boolean;variant?:'membership'}) {
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  useModalA11y({open:true,onClose:close,containerRef:ref})
  return <div className="at-scrim" onMouseDown={e=>{if(e.target===e.currentTarget) close()}}>
    <div ref={ref} className={'at-dialog '+(wide?'wide ':'')+(variant??'')} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
      <header><h2 id={id}>{title}</h2><button className="at-icon" aria-label="Schließen" onClick={close}><X size={20}/></button></header>{children}
    </div>
  </div>
}
