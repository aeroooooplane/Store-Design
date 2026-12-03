import { useId } from 'react'
import type { ReactNode } from 'react'

export function LightboxHint({ text, children }: { text: string; children: ReactNode }) {
  const id = useId()
  return (
    <span className="lightbox-hint" aria-describedby={id}>
      {children}
      <span id={id} role="tooltip" className="lightbox-tooltip">
        {text}
      </span>
    </span>
  )
}
