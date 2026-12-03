import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
export function PositionOverlay({
  children,
  disabled = false,
}: {
  children: ReactNode
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false),
    button = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null)
  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
  }
  useEffect(() => {
    if (!open) return
    const zone = panel.current?.parentElement?.closest('.cp-zone,.lightbox-parameters')
    const frame = requestAnimationFrame(() =>
      panel.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true }),
    )
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !zone?.contains(e.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
      }
    }
    document.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', outside)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
    }
  }, [open])
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        className="cp-position"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        平面位置
      </button>
      <div
        ref={panel}
        className={'cp-position-panel' + (open ? ' is-open' : '')}
        role="group"
        aria-label="平面位置"
        aria-hidden={!open}
        inert={!open}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Tab') {
            const nodes = Array.from(
              panel.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled),input:not(:disabled)',
              ) ?? [],
            )
            const first = nodes[0],
              last = nodes.at(-1)
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault()
              last?.focus()
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault()
              first?.focus()
            }
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            close()
          }
        }}
      >
        <header>
          <strong>平面位置</strong>
          <button type="button" aria-label="收起平面位置" onClick={close}>
            <X size={16} />
          </button>
        </header>
        {children}
        <button type="button" onClick={close}>
          完成
        </button>
      </div>
    </>
  )
}
