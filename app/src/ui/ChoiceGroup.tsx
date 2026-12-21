import type { ReactNode } from 'react'
import { useSelectionMotion } from './useSelectionMotion'

/** One visible pressed option, with the same label and state for assistive technology. */
export function ChoiceGroup({ label, value, children }: {
  label: string
  value: string | boolean
  children: ReactNode
}) {
  const ref = useSelectionMotion<HTMLDivElement>(value)
  return <div ref={ref} className="ui-choices ui-selection" role="group" aria-label={label}>{children}</div>
}
