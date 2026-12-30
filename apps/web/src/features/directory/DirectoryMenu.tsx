import { useEffect, useRef, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
export function DirectoryMenu({
  children,
  onClose,
}: {
  children: ReactNode
  onClose?: () => void
}) {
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
        if (!event.currentTarget.open) onClose?.()
      }}
    >
      <summary aria-label="更多操作" title="更多操作">
        <Ellipsis size={16} />
      </summary>
      <div className="directory-menu-content">{children}</div>
    </details>
  )
}
