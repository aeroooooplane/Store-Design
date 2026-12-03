import { useEffect, useRef, useState } from 'react'
import type { Dispatch } from 'react'
import {
  LIGHTBOX_PRODUCTS,
  LIGHTBOX_LABELS,
  itemElevation,
  lightboxOrientation,
  roundM,
  wallArtSize,
} from '@store/shared'
import type { LayoutItem, LightboxProduct, Space } from '@store/shared'
import type { EditorAction } from '../editor-state.ts'
import { lightboxCanvas } from './canvas.ts'

export function LightboxFields({
  item,
  space,
  dispatch,
}: {
  item: LayoutItem
  space: Space
  dispatch: Dispatch<EditorAction>
}) {
  const size = wallArtSize(item),
    product = item.lightboxProduct
  const orientation = lightboxOrientation(size.w, size.h)
  const preview = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let active = true
    if (!product || item.artwork) return
    lightboxCanvas(product, size.w, size.h)
      .then((canvas) => {
        if (!active || !preview.current) return
        const target = preview.current
        target.width = canvas.width
        target.height = canvas.height
        target.getContext('2d')?.drawImage(canvas, 0, 0)
        setReady(true)
        setError('')
      })
      .catch(() => {
        if (active) {
          setReady(false)
          setError('画面加载失败，请重新选择产品重试')
        }
      })
    return () => {
      active = false
    }
  }, [product, size.w, size.h, item.artwork])
  function select(product: LightboxProduct | null) {
    setReady(false)
    setError('')
    dispatch({ type: 'setLightboxProduct', id: item.id, product })
  }
  function turn(next: 'landscape' | 'portrait') {
    if (next === orientation) return
    dispatch({
      type: 'resizeWallArt',
      id: item.id,
      width: size.h,
      height: size.w,
      space,
      at: {
        cx: item.cx,
        cz: item.cz,
        elevation: roundM(Math.max(0, itemElevation(item) + item.h - size.w)),
      },
    })
  }
  return (
    <section aria-label="灯箱产品模板">
      <label className="field-row">
        产品
        <select
          aria-label="灯箱产品"
          disabled={item.locked}
          value={product ?? ''}
          onChange={(e) => select((e.target.value || null) as LightboxProduct | null)}
        >
          <option value="">原画面</option>
          {LIGHTBOX_PRODUCTS.map((id) => (
            <option key={id} value={id}>
              {LIGHTBOX_LABELS[id]}
            </option>
          ))}
        </select>
      </label>
      <div className="field-row">
        画面方向
        <span className="tabs" role="group" aria-label="灯箱方向">
          {(['landscape', 'portrait'] as const).map((next) => (
            <button
              type="button"
              key={next}
              aria-pressed={orientation === next}
              disabled={
                item.locked ||
                (next !== orientation && (size.w === size.h || size.w > space.height))
              }
              title={
                size.w === size.h
                  ? '宽高相等按横版处理'
                  : next !== orientation && size.w > space.height
                    ? '切换后高度超过空间层高'
                    : undefined
              }
              onClick={() => turn(next)}
            >
              {next === 'landscape' ? '横版' : '竖版'}
            </button>
          ))}
        </span>
      </div>
      <p className="hint">宽度大于或等于高度为横版；修改尺寸后自动调整排版。切换方向会互换宽高。</p>
      {item.artwork && product && (
        <>
          <p className="hint">当前使用自定义画面。</p>
          <button type="button" disabled={item.locked} onClick={() => select(product)}>
            使用所选产品画面
          </button>
        </>
      )}
      {product && !item.artwork && (
        <>
          <canvas
            ref={preview}
            role="img"
            aria-label={`${LIGHTBOX_LABELS[product]}灯箱画面预览`}
            style={{
              display: 'block',
              width: '100%',
              height: 'auto',
              maxHeight: 240,
              objectFit: 'contain',
            }}
          />
          {!ready && !error && <p role="status">正在准备画面…</p>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  )
}
