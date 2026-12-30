import { useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Grid3X3, Minus, Pause, Play, Plus, SlidersHorizontal } from 'lucide-react'
import { ledWidth } from '@store/shared'
import type { LayoutItem } from '@store/shared'
import { apiHref } from '../../../api/deployment.ts'

export function LedButton({
  hint,
  children,
  onClick,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { hint: string }) {
  const [dismissed, hide] = useState(false)
  const held = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  function cancel() {
    window.clearTimeout(timer.current)
  }
  return (
    <button
      type="button"
      {...props}
      data-led-tip={dismissed ? undefined : hint}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          hide(true)
          e.stopPropagation()
        }
      }}
      onPointerEnter={() => hide(false)}
      onBlur={() => hide(true)}
      onFocus={() => hide(false)}
      onPointerDown={(e) => {
        held.current = false
        if (e.pointerType === 'touch') {
          cancel()
          const button = e.currentTarget
          timer.current = window.setTimeout(() => {
            held.current = true
            button.focus()
            hide(false)
          }, 450)
        }
      }}
      onPointerCancel={cancel}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onClick={(e) => {
        if (held.current && e.detail !== 0) {
          held.current = false
          return
        }
        onClick?.(e)
        hide(true)
      }}
    >
      {children}
    </button>
  )
}

export function LedStepper({
  label,
  value,
  more,
  less,
  step,
  trim = false,
  children,
}: {
  label: string
  value: string
  more?: (() => void) | undefined
  less?: (() => void) | undefined
  step: string
  trim?: boolean
  children?: ReactNode
}) {
  return (
    <div className="led-step">
      <b>{label}</b>
      <div>
        <LedButton
          aria-label={'增加' + label}
          hint={label + '增加' + step}
          disabled={!more}
          onClick={more}
        >
          <Plus size={15} />
        </LedButton>
        {children ?? <output>{value}</output>}
        <LedButton
          aria-label={'减少' + label}
          hint={trim ? '减至 0 时收回该面' : label + '减少' + step}
          disabled={!less}
          onClick={less}
        >
          <Minus size={15} />
        </LedButton>
      </div>
    </div>
  )
}

export function LedPreview({
  item,
  marks,
  editing,
  toggle,
  children,
}: {
  item: LayoutItem
  marks: number[]
  editing: boolean
  toggle: () => void
  children: ReactNode
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const [grid, setGrid] = useState(true)
  const led = item.led!,
    width = ledWidth(led),
    fit = item.artwork?.fit ?? led.fit
  const src =
    import.meta.env.BASE_URL +
    'screen-loops/' +
    (width >= item.h ? 'landscape' : 'portrait') +
    '.mp4'
  return (
    <div className="led-preview">
      <div className="led-bar">
        <b>{editing ? '安装位置' : '预览'}</b>
        <output aria-live="polite">
          {Math.round(width * 1000)} × {Math.round(item.h * 1000)} mm
        </output>
        <LedButton
          className="icon-button"
          aria-label="安装位置与框选"
          aria-pressed={editing}
          hint={editing ? '返回画面预览' : '框选铺设区域、精确调整尺寸'}
          onClick={() => {
            setPlaying(false)
            toggle()
          }}
        >
          <SlidersHorizontal size={16} />
        </LedButton>
        {!editing && (
          <LedButton
            className="icon-button"
            aria-label="显示分块"
            aria-pressed={grid}
            hint={grid ? '隐藏分块' : '显示分块'}
            onClick={() => setGrid(!grid)}
          >
            <Grid3X3 size={16} />
          </LedButton>
        )}
        {!editing && !item.artwork && (
          <LedButton
            className="icon-button led-play"
            aria-label={playing ? '暂停预览' : '播放预览'}
            hint={playing ? '暂停预览' : '播放预览'}
            onClick={() => {
              const el = video.current
              if (!el) return
              if (el.paused)
                void el.play().catch((e: unknown) => {
                  if (!(e instanceof DOMException && e.name === 'AbortError')) setFailed(true)
                })
              else el.pause()
            }}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </LedButton>
        )}
      </div>
      {editing ? (
        children
      ) : (
        <div className="led-stage">
          <div
            className="led-picture"
            style={{
              aspectRatio: String(width / item.h),
              width: 'min(100%, ' + (148 * width) / item.h + 'px)',
            }}
          >
            {item.artwork ? (
              <img
                src={apiHref('/api/v1/model-artwork/' + item.artwork.fileId)}
                alt="自定义画面"
                style={{ objectFit: fit }}
              />
            ) : (
              <video
                ref={video}
                src={src}
                muted
                playsInline
                loop
                preload="auto"
                style={{ objectFit: fit }}
                onPlaying={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onError={() => setFailed(true)}
                onLoadedData={() => setFailed(false)}
                onEmptied={() => setPlaying(false)}
              />
            )}
            {failed && !item.artwork && <span role="alert">视频暂不可用</span>}
            {grid && (
              <svg aria-label="LED 模组分块" viewBox="0 0 1 1" preserveAspectRatio="none">
                {marks.map((at, i) => (
                  <path key={i} d={'M' + at + ' 0V1'} vectorEffect="non-scaling-stroke" />
                ))}
                {Array.from({ length: led.rows - 1 }, (_, i) => (
                  <path
                    key={'r' + i}
                    d={'M0 ' + (i + 1) / led.rows + 'H1'}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
