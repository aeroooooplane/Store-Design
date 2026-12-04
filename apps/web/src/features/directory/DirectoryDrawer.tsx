import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function DirectoryDrawer({
  title,
  busy = false,
  onClose,
  children,
}: {
  title: string
  busy?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!returnFocus.current && document.activeElement instanceof HTMLElement)
      returnFocus.current = document.activeElement
    dialog.showModal()
    const frame = requestAnimationFrame(() =>
      dialog
        .querySelector<HTMLInputElement>('input:not([type=hidden])')
        ?.focus({ preventScroll: true }),
    )
    return () => {
      cancelAnimationFrame(frame)
      dialog.close()
      requestAnimationFrame(() => {
        if (!dialog.open && returnFocus.current?.isConnected)
          returnFocus.current.focus({ preventScroll: true })
      })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="directory-drawer"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget || busy) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          onClose()
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭新建"
          disabled={busy}
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>
      {children}
    </dialog>
  )
}
