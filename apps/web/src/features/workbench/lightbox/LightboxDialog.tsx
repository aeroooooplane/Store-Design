import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export function LightboxDialog({
  title,
  children,
  onClose,
  busy = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const label = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="lightbox-dialog"
      aria-labelledby={label}
      onCancel={(event) => {
        if (busy) event.preventDefault()
        else onClose()
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) onClose()
      }}
    >
      <div className="lightbox-dialog-content">
        <header>
          <h3 id={label}>{title}</h3>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭窗口"
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
