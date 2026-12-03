import type { Dispatch, ReactNode } from 'react'
import {
  LIGHTBOX_PRODUCTS,
  LIGHTBOX_LABELS,
  itemElevation,
  lightboxOrientation,
  roundM,
  wallArtSize,
} from '@store/shared'
import type { LayoutItem, LightboxProduct, Market, Space } from '@store/shared'
import type { EditorAction } from '../editor-state.ts'
import { LightboxHint } from './LightboxHint.tsx'

export function LightboxFields({
  item,
  space,
  dispatch,
  market,
  custom,
  center,
}: {
  item: LayoutItem
  space: Space
  dispatch: Dispatch<EditorAction>
  market: Market
  custom: ReactNode
  center: ReactNode
}) {
  const size = wallArtSize(item)
  const orientation = lightboxOrientation(size.w, size.h)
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
    <section className="lightbox-controls" aria-label="灯箱产品模板">
      <div className="lightbox-row">
        {market === 'domestic' ? (
          <LightboxHint text="选择产品画面；选择后替换当前自定义画面，保留灯箱尺寸。">
            <select
              aria-label="灯箱产品"
              disabled={item.locked}
              value={item.artwork ? 'custom' : (item.lightboxProduct ?? '')}
              onChange={(e) =>
                dispatch({
                  type: 'setLightboxProduct',
                  id: item.id,
                  product: (e.target.value || null) as LightboxProduct | null,
                })
              }
            >
              {item.artwork && (
                <option value="custom" disabled>
                  自定义画面
                </option>
              )}
              <option value="">原画面</option>
              {LIGHTBOX_PRODUCTS.map((id) => (
                <option key={id} value={id}>
                  {LIGHTBOX_LABELS[id]}
                </option>
              ))}
            </select>
          </LightboxHint>
        ) : (
          <span className="lightbox-source">{item.artwork ? '自定义画面' : '原画面'}</span>
        )}
        {custom}
      </div>
      <div className="lightbox-row">
        <div className="lightbox-orientation" role="group" aria-label="灯箱方向">
          {(['landscape', 'portrait'] as const).map((next) => {
            const reason =
              size.w === size.h
                ? '宽高相等按横版处理'
                : next !== orientation && size.w > space.height
                  ? '切换后高度超过空间层高'
                  : '宽度大于或等于高度为横版；切换方向互换宽高，保持顶边高度。'
            return (
              <LightboxHint key={next} text={reason}>
                <button
                  type="button"
                  aria-pressed={orientation === next}
                  disabled={
                    item.locked ||
                    (next !== orientation && (size.w === size.h || size.w > space.height))
                  }
                  onClick={() => turn(next)}
                >
                  {next === 'landscape' ? '横版' : '竖版'}
                </button>
              </LightboxHint>
            )
          })}
        </div>
        {center}
      </div>
    </section>
  )
}
