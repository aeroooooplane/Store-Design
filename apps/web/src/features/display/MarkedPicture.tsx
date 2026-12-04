import { useContext, useEffect, useRef, useState } from 'react'
import { DisplayPictureFit } from './display-picture-fit.ts'

export interface PictureMark {
  id: string
  label: string
  /** 0–1 across and down the picture. */
  x: number
  y: number
  /** Side tables are drawn in a different colour. */
  tone?: 'island' | 'side'
}

interface MarkedPictureProps {
  src: string
  alt: string
  marks: PictureMark[]
  selectedId?: string | null
  /** Moving a label; omitted: the labels stay where they are. */
  onMove?: ((id: string, x: number, y: number) => void) | undefined
  onSelect?: ((id: string) => void) | undefined
  /** A click on the picture away from the labels (e.g. to place a new table). */
  onPick?: ((x: number, y: number) => void) | undefined
  fit?: 'cover' | 'contain'
  className?: string
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/**
 * A picture with round table labels (e.g. 4-1) that can be dragged where the tables are. The
 * positions are kept as fractions of the picture, so they do not depend on the shown size.
 */
export function MarkedPicture({
  src,
  alt,
  marks,
  selectedId,
  onMove,
  onSelect,
  onPick,
  className,
  fit: requestedFit,
}: MarkedPictureProps) {
  const viewportFit = useContext(DisplayPictureFit)
  const fit = requestedFit === 'cover' ? viewportFit : requestedFit
  const box = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [natural, setNatural] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!fit || !viewport.current) return
    const el = viewport.current
    const resize = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()
    return () => observer.disconnect()
  }, [fit])
  const scale =
    natural.width && natural.height && size.width && size.height
      ? (fit === 'cover' ? Math.max : Math.min)(
          Math.max(1, size.width - (fit === 'contain' ? 36 : 0)) / natural.width,
          Math.max(1, size.height - (fit === 'contain' ? 36 : 0)) / natural.height,
        )
      : 0
  const pictureStyle =
    fit && scale
      ? {
          position: 'absolute' as const,
          width: natural.width * scale,
          height: natural.height * scale,
          left: (size.width - natural.width * scale) / 2,
          top: (size.height - natural.height * scale) / 2,
        }
      : undefined

  const [dragging, setDragging] = useState<string | null>(null)

  const at = (event: { clientX: number; clientY: number }) => {
    const rect = box.current?.getBoundingClientRect()
    if (!rect || !rect.width || !rect.height) return null
    return {
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    }
  }

  const picture = (
    <div
      ref={box}
      style={pictureStyle}
      className={`${fit ? 'marked-picture-content' : 'marked-picture'}${className ? ` ${className}` : ''}`}
      onPointerMove={(event) => {
        if (!dragging || !onMove) return
        const p = at(event)
        if (p) onMove(dragging, p.x, p.y)
      }}
      onPointerUp={() => setDragging(null)}
      onPointerLeave={() => setDragging(null)}
      onClick={(event) => {
        if (event.target !== event.currentTarget && !(event.target instanceof HTMLImageElement))
          return
        const p = at(event)
        if (p && onPick) onPick(p.x, p.y)
      }}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        onLoad={(e) =>
          setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })
        }
      />
      {marks.map((m) => (
        <button
          key={m.id}
          type="button"
          className={`picture-mark${m.tone === 'side' ? ' side' : ''}${m.id === selectedId ? ' selected' : ''}`}
          style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
          aria-label={m.label}
          aria-pressed={m.id === selectedId}
          onClick={() => onSelect?.(m.id)}
          title={onMove ? `${m.label}：拖动到桌子上` : m.label}
          onPointerDown={(event) => {
            event.preventDefault()
            onSelect?.(m.id)
            if (onMove) {
              ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
              setDragging(m.id)
            }
          }}
          onPointerMove={(event) => {
            if (dragging !== m.id || !onMove) return
            const p = at(event)
            if (p) onMove(m.id, p.x, p.y)
          }}
          onPointerUp={() => setDragging(null)}
        >
          {m.label}
        </button>
      ))}
    </div>
  )
  return fit ? (
    <div ref={viewport} className={`marked-picture marked-picture-fit marked-picture-${fit}`}>
      {picture}
    </div>
  ) : (
    picture
  )
}
