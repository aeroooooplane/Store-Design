import { useEffect, useRef, useState } from 'react'
import { Minimize2, PictureInPicture2 } from 'lucide-react'
import './mini-preview.css'

export function useMiniPreview() {
  const [collapsed, setCollapsed] = useState(false)
  const collapseRef = useRef<HTMLButtonElement>(null)
  const restoreRef = useRef<HTMLButtonElement>(null)
  const moveFocus = useRef(false)
  useEffect(() => {
    if (!moveFocus.current) return
    ;(collapsed ? restoreRef : collapseRef).current?.focus({ preventScroll: true })
    moveFocus.current = false
  }, [collapsed])
  return {
    collapsed,
    collapseRef,
    restoreRef,
    collapse: () => {
      moveFocus.current = true
      setCollapsed(true)
    },
    expand: () => {
      moveFocus.current = true
      setCollapsed(false)
    },
  }
}

type MiniPreviewState = ReturnType<typeof useMiniPreview>

export function MiniPreviewCollapse({ preview }: { preview: MiniPreviewState }) {
  return (
    <button
      type="button"
      ref={preview.collapseRef}
      className="mini-preview-collapse icon-button"
      aria-label="收起预览小窗"
      title="收起预览小窗"
      onKeyDown={(event) => event.stopPropagation()}
      onClick={preview.collapse}
    >
      <Minimize2 size={16} aria-hidden="true" />
    </button>
  )
}

export function MiniPreviewRestore({ preview }: { preview: MiniPreviewState }) {
  return (
    <button
      type="button"
      ref={preview.restoreRef}
      className={`mini-preview-restore icon-button${preview.collapsed ? ' is-visible' : ''}`}
      aria-label="展开预览小窗"
      title="展开预览小窗"
      aria-expanded={!preview.collapsed}
      aria-hidden={!preview.collapsed}
      disabled={!preview.collapsed}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={preview.expand}
    >
      <PictureInPicture2 size={20} aria-hidden="true" />
    </button>
  )
}
