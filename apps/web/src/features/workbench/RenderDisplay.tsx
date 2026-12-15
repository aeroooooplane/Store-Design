import { useCallback, useLayoutEffect, useRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { onPicture, projectToView } from '@store/shared'
import type { DisplayTable, Layout } from '@store/shared'
import type { ViewPose } from '../viewer3d/white-scene.ts'
import { MiniPreviewCollapse, MiniPreviewRestore, useMiniPreview } from './MiniPreview.tsx'
import { PlanView } from './PlanView.tsx'
import './render-display.css'

type Frame = (view: ViewPose, aspect: number) => void

interface Props {
  active: boolean
  hidden: boolean
  editingBackground: boolean
  planMain: boolean
  swap: () => void
  plan: ComponentProps<typeof PlanView>
  layout: Layout
  tables: DisplayTable[] | undefined
  selected: string | null
  select: (id: string) => void
  children: (onFrame: Frame | undefined) => ReactNode
}

export function RenderDisplay({
  active,
  hidden,
  editingBackground,
  planMain,
  swap,
  plan,
  layout,
  tables,
  selected,
  select,
  children,
}: Props) {
  const preview = useMiniPreview()
  const svg = useRef<SVGSVGElement>(null)
  const marks = useRef<HTMLDivElement>(null)
  const current = tables?.find((t) => t.sourceId === selected) ?? tables?.[0]

  // Move just the DOM badges on orbit/zoom. No React or WebGL remount per frame.
  const frame = useCallback(
    (view: ViewPose, aspect: number) => {
      const layer = marks.current
      if (!layer) return
      tables?.forEach(({ sourceId, plan: { cx, cz } }, index) => {
        const button = layer.children[index] as HTMLElement | undefined
        if (!button) return
        const h = layout.items.find((i) => i.id === sourceId)?.h ?? 0.9
        const p = projectToView(view, aspect, [cx, h, cz])
        if (!onPicture(p, 0)) {
          button.style.visibility = 'hidden'
          return
        }
        button.style.left = p.x * 100 + '%'
        button.style.top = p.y * 100 + '%'
        button.style.visibility = 'visible'
      })
    },
    [tables, layout],
  )

  useLayoutEffect(() => {
    const drawing = svg.current
    const layer = marks.current
    if (!planMain || !drawing || !layer) return
    const place = () => {
      const matrix = drawing.getScreenCTM?.()
      if (!matrix) return
      const rect = layer.getBoundingClientRect()
      tables?.forEach(({ plan: { cx, cz } }, index) => {
        const { a, b, c, d, e, f } = matrix
        const button = layer.children[index] as HTMLElement
        button.style.left = a * cx + c * cz + e - rect.left + 'px'
        button.style.top = b * cx + d * cz + f - rect.top + 'px'
        button.style.visibility = 'visible'
      })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(drawing)
    return () => observer.disconnect()
  }, [planMain, tables, plan.space, layout])

  const mini = ' view-mini mini-preview' + (preview.collapsed ? ' is-collapsed' : '')
  const controls = (
    <>
      <button
        type="button"
        className="view-switch"
        aria-label={planMain ? '切换到整店三维' : '切换到展陈平面图'}
        onClick={swap}
      />
      <MiniPreviewCollapse preview={preview} />
    </>
  )
  return (
    <>
      <div
        className={
          'render-live' + (planMain ? mini : '') + (editingBackground ? ' editing-background' : '')
        }
        hidden={hidden}
        inert={planMain && preview.collapsed}
        aria-hidden={planMain && preview.collapsed}
      >
        {children(active && !planMain && tables?.length ? frame : undefined)}
        {planMain && controls}
      </div>
      {active && (
        <>
          <div
            className={'render-plan' + (planMain ? '' : mini)}
            inert={!planMain && preview.collapsed}
            aria-hidden={!planMain && preview.collapsed}
          >
            <PlanView {...plan} svgRef={svg} compact={!planMain} />
            {!planMain && controls}
          </div>
          <div className="render-table-marks" ref={marks} key={planMain ? 'plan' : 'shop'}>
            {tables?.map((t) => (
              <button
                key={t.sourceId}
                type="button"
                className={
                  'picture-mark' +
                  (t.kind === 'side' ? ' side' : '') +
                  (t === current ? ' selected' : '')
                }
                aria-label={'选择展桌 ' + t.label}
                aria-pressed={t === current}
                onClick={() => select(t.sourceId)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <MiniPreviewRestore preview={preview} />
        </>
      )}
    </>
  )
}
