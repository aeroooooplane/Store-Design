import { X } from 'lucide-react'
import { trayName } from './tray-name.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DisplayRules, DisplayRulesView, SiStyle } from '@store/shared'
import { displayChoices } from '@store/shared'
import { photoOf } from './photos.ts'

export interface PickerTarget {
  /** e.g. "A桌 L1". */
  title: string
  slot: string
  current: string | null
  /** Where it opens, in page (client) pixels. */
  at: { x: number; y: number }
}

interface UnitPickerProps {
  target: PickerTarget
  contained?: boolean
  rules: DisplayRules
  photos: DisplayRulesView['photos']
  si: SiStyle
  onPick: (unit: string | null) => void
  onClose: () => void
}

/**
 * Chooses what a slot holds: every display unit with its tray picture and name (and 待定).
 * Opens next to the click, closes on a choice, Esc or a click elsewhere.
 */
export function UnitPicker({
  target,
  rules,
  photos,
  si,
  onPick,
  onClose,
  contained = false,
}: UnitPickerProps) {
  const box = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  const [search, setSearch] = useState('')
  useEffect(() => {
    closeRef.current = onClose
  })
  const [place, setPlace] = useState({ left: target.at.x, top: target.at.y })

  // Keep the panel inside the window.
  useLayoutEffect(() => {
    const el = box.current
    if (!el || contained) return
    const { width, height } = el.getBoundingClientRect()
    setPlace({
      left: Math.max(8, Math.min(target.at.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(target.at.y, window.innerHeight - height - 8)),
    })
  }, [target.at.x, target.at.y, contained])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closeRef.current()
      }
    }
    const onDown = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown, true)
    box.current
      ?.querySelector<HTMLElement>(contained ? 'input' : '[aria-pressed="true"]')
      ?.focus({ preventScroll: true })
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true })
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [contained])

  const choices = [
    {
      id: null,
      label: '待定',
      shortName: '待定',
      specification: '',
      status: '',
      source: '',
      url: null as string | null,
    },
    ...displayChoices(rules, si).map((u) => ({
      id: u.id,
      label: u.label,
      shortName: trayName(u.id, u.label),
      specification: u.specification,
      status: u.status,
      source: u.source,
      url: photoOf(photos, u.id, si)?.url ?? null,
    })),
  ]
  const visibleChoices = choices.filter((c) =>
    `${c.shortName} ${c.label} ${c.specification}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  return (
    <div
      ref={box}
      className={`unit-picker${contained ? ' unit-picker-contained' : ''}`}
      role="dialog"
      aria-label={`${target.title} 选择陈列内容`}
      style={contained ? undefined : { left: place.left, top: place.top }}
    >
      {contained ? (
        <div className="unit-picker-search">
          <input
            type="search"
            aria-label="搜索陈列产品"
            placeholder="搜索产品"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            type="button"
            className="icon-button"
            aria-label="关闭产品选择"
            title="关闭"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <>
          <header>
            <strong>{target.title}</strong>
            <span className="hint">选择陈列内容</span>
            <button type="button" className="link-button" onClick={onClose}>
              关闭
            </button>
          </header>
          <p className="hint unit-picker-count">
            {si} · {choices.length - 1} 个陈列选项 ·{' '}
            {(rules.catalog ?? []).filter((c) => c.si === si).length || choices.length - 1}{' '}
            个来源规格；每次选择占 1 个托盘位
          </p>
        </>
      )}
      <div className="unit-picker-grid">
        {visibleChoices.map((c) => (
          <button
            key={c.id ?? ''}
            type="button"
            aria-label={c.shortName}
            aria-pressed={c.id === target.current}
            title={[...new Set([c.shortName, c.label, c.specification, c.status, c.source])]
              .filter(Boolean)
              .join(' · ')}
            onClick={() => onPick(c.id)}
          >
            <span className="unit-picker-photo">
              {c.url ? (
                <img src={c.url} alt="" loading="lazy" />
              ) : (
                <span>{c.id ? '暂无图片' : '—'}</span>
              )}
            </span>
            {!contained && <span className="unit-picker-name">{c.shortName}</span>}
            {!contained && c.specification && (
              <span className="unit-picker-spec">{c.specification}</span>
            )}
            {!contained && c.status && <span className="unit-picker-status">{c.status}</span>}
          </button>
        ))}
      </div>
      {contained && visibleChoices.length === 0 && <p className="notice">没有匹配产品。</p>}
    </div>
  )
}
