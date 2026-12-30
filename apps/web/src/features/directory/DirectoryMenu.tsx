import { useEffect, useRef, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
export function DirectoryMenu({
  children,
  trigger,
  onClose,
}: {
  children: ReactNode
  trigger?: { label: string; icon: ReactNode; onOpen: () => void }
  onClose?: () => void
}) {
  const label = trigger?.label ?? '更多操作'
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target) && ref.current)
        ref.current.open = false
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.open) {
        ref.current.open = false
        ref.current.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  return (
    <details
      className="directory-menu"
      ref={ref}
      onToggle={(event) => {
        if (event.currentTarget.open) trigger?.onOpen()
        else onClose?.()
      }}
    >
      <summary aria-label={label} title={label}>
        {trigger?.icon ?? <Ellipsis size={16} aria-hidden="true" />}
      </summary>
      <div className="directory-menu-content">{children}</div>
    </details>
  )
}
