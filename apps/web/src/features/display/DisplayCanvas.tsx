import { useState, type ReactNode } from 'react'
import { ArrowLeftRight, Maximize } from 'lucide-react'
import { DisplayPictureFit } from './display-picture-fit.ts'

/** Both views stay mounted; swapping changes only their slots, never table selection. */
export function DisplayCanvas({
  plan,
  picture,
  hasPicture,
  title,
  tools,
  embedded = false,
}: {
  plan: ReactNode
  picture: ReactNode
  hasPicture: boolean
  title: string
  embedded?: boolean
  tools?: ReactNode
}) {
  const [whole, setWhole] = useState(false)
  const [preferred, setPreferred] = useState<'plan' | 'picture' | null>(null)
  const main = preferred ?? (hasPicture ? 'picture' : 'plan')
  return (
    <section
      className={`display-canvas${embedded ? ' display-canvas-embedded' : ' wb-card'}`}
      aria-label="展陈画布"
    >
      {!embedded && <h2 className="node-heading">{title}</h2>}
      {!embedded && (
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="展陈视图">
            <button
              type="button"
              aria-pressed={main === 'plan'}
              onClick={() => setPreferred('plan')}
            >
              平面图
            </button>
            <button
              type="button"
              aria-pressed={main === 'picture'}
              onClick={() => setPreferred('picture')}
            >
              效果图
            </button>
          </div>
          {tools}
        </div>
      )}
      <div className={`display-viewport display-main-${main}`}>
        <div
          className={`display-view display-view-plan ${main === 'plan' ? 'display-primary' : 'display-thumbnail'}`}
        >
          {plan}
          {main !== 'plan' && (
            <button
              type="button"
              className="display-thumbnail-trigger"
              aria-label="点击小图切换到平面图"
              onClick={() => setPreferred('plan')}
            />
          )}
        </div>
        <div
          className={`display-view display-view-picture ${main === 'picture' ? 'display-primary' : 'display-thumbnail'}`}
        >
          <DisplayPictureFit.Provider value={main === 'picture' && !whole ? 'cover' : 'contain'}>
            {picture}
          </DisplayPictureFit.Provider>
          {main !== 'picture' && (
            <button
              type="button"
              className="display-thumbnail-trigger"
              aria-label="点击小图切换到效果图"
              onClick={() => setPreferred('picture')}
            />
          )}
        </div>
        {main === 'picture' && hasPicture && (
          <button
            type="button"
            className="display-fit with-icon"
            aria-pressed={whole}
            onClick={() => setWhole(!whole)}
            title="查看完整效果图，校准裁切范围外的编号"
          >
            <Maximize size={14} aria-hidden="true" />
            {whole ? '满铺显示' : '完整图'}
          </button>
        )}
        <button
          type="button"
          className="display-swap with-icon"
          onClick={() => setPreferred(main === 'plan' ? 'picture' : 'plan')}
          title="交换主视图与缩略图"
        >
          <ArrowLeftRight size={14} aria-hidden="true" />
          {main === 'plan' ? '效果图' : '平面图'}
        </button>
      </div>
    </section>
  )
}
