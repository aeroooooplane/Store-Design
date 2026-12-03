import { useEffect, useRef, useState } from 'react'
import type { Dispatch, ReactNode } from 'react'
import {
  LockKeyhole,
  UnlockKeyhole,
  RotateCcwSquare,
  RotateCwSquare,
  Trash2,
  X,
} from 'lucide-react'
import { itemElevation, itemMount, mToMm, mmToM, roundM, wallArtSize } from '@store/shared'
import type { Asset, Layout, LayoutItem, Market, Space } from '@store/shared'
import { ItemFunctionIcon } from '../../../components/StoreIcons.tsx'
import { CommitInput } from '../../../components/CommitInput.tsx'
import type { EditorAction } from '../editor-state.ts'
import { wallClearanceCenter } from '../plan-editor/wall-clearance.ts'
import { ModelArtworkEditor } from '../model-artwork/ModelArtworkEditor.tsx'
import { LightboxFields } from './LightboxFields.tsx'
import { LightboxHint } from './LightboxHint.tsx'
import { LightboxDialog } from './LightboxDialog.tsx'
import './lightbox-properties.css'

const PRESETS = [
  [1200, 800],
  [1700, 980],
  [2000, 1000],
] as const

export function LightboxProperties({
  item,
  asset,
  layout,
  projectId,
  market,
  space,
  dispatch,
  onRotate,
}: {
  item: LayoutItem
  asset: Asset | undefined
  layout: Layout | undefined
  projectId: string | undefined
  market: Market
  space: Space
  dispatch: Dispatch<EditorAction>
  onRotate: (by: 90 | -90) => void
}) {
  const size = wallArtSize(item)
  const top = roundM(itemElevation(item) + item.h)
  const [lockedRatio, setLockedRatio] = useState(false)
  const [presetsOpen, setPresetsOpen] = useState(false)
  const [dialog, setDialog] = useState<'upload' | 'position' | null>(null)
  const [error, setError] = useState('')
  const [uploadBusy, setUploadBusy] = useState(false)
  const parameters = useRef<HTMLDivElement>(null)
  const presets = useRef<HTMLDivElement>(null)
  const presetButton = useRef<HTMLButtonElement>(null)
  const clearance = wallClearanceCenter(
    item,
    space,
    layout?.items ?? [item],
    layout?.fixtures,
    asset?.front ?? null,
  )
  const centerHint =
    'reason' in clearance
      ? clearance.reason
      : `按当前墙面左右内容之间的净空居中（净空 ${mToMm(clearance.length)} mm），高度和朝向不变。`
  function closePresets(restoreFocus = true) {
    setPresetsOpen(false)
    if (restoreFocus) requestAnimationFrame(() => presetButton.current?.focus())
  }
  useEffect(() => {
    if (!presetsOpen) return
    const frame = requestAnimationFrame(() =>
      presets.current
        ?.querySelector<HTMLButtonElement>('button[data-preset]:not(:disabled)')
        ?.focus(),
    )
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !parameters.current?.contains(event.target))
        setPresetsOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('pointerdown', outside)
    }
  }, [presetsOpen])
  function resize(width: number, height: number) {
    if (![width, height].every((n) => Number.isFinite(n) && n >= 0.001 && n <= 50)) {
      setError('宽高需在 1–50000 mm 内')
      return
    }
    if (height > top + 0.000001) {
      setError(`上边沿中点固定，高度不能超过 ${mToMm(top)} mm；请先调整离地高度`)
      return
    }
    setError('')
    dispatch({ type: 'resizeWallArt', id: item.id, width, height, space })
  }
  function dimension(axis: 'w' | 'h', next: string) {
    const n = mmToM(Number(next))
    const ratio = size.w / size.h
    resize(
      axis === 'w' ? n : lockedRatio ? n * ratio : size.w,
      axis === 'h' ? n : lockedRatio ? n / ratio : size.h,
    )
  }
  const field = (
    label: string,
    accessible: string,
    value: number,
    unit: string,
    onCommit: (next: string) => void,
    action: ReactNode,
  ) => (
    <div className="lightbox-row">
      <label className="lightbox-field">
        <span>{label}</span>
        <span className="lightbox-value">
          <CommitInput
            aria-label={accessible}
            value={value}
            step={unit === '°' ? 1 : 10}
            disabled={item.locked}
            onCommit={onCommit}
          />
          <span>{unit}</span>
        </span>
      </label>
      {action}
    </div>
  )
  return (
    <div className="wb-card properties lightbox-properties" aria-label="选中道具">
      <div className="properties-head">
        <h3 className="with-cat">
          <ItemFunctionIcon fn={item.function} name={item.name} size={18} />
          {item.name}
        </h3>
        <LightboxHint text="删除当前灯箱（Delete）">
          <button
            type="button"
            className="icon-button"
            aria-label="删除道具"
            disabled={item.locked}
            onClick={() => dispatch({ type: 'remove', id: item.id })}
          >
            <Trash2 size={16} />
          </button>
        </LightboxHint>
      </div>
      <LightboxFields
        item={item}
        space={space}
        dispatch={dispatch}
        market={market}
        custom={
          <LightboxHint
            text={
              projectId
                ? '上传、粘贴或拖入图片，仅替换当前灯箱画面。'
                : '请先保存项目，再上传画面。'
            }
          >
            <button
              type="button"
              className="lightbox-accent"
              disabled={item.locked || !projectId}
              onClick={() => setDialog('upload')}
            >
              自定义
            </button>
          </LightboxHint>
        }
        center={
          <LightboxHint text={centerHint}>
            <button
              type="button"
              disabled={item.locked || 'reason' in clearance}
              onClick={() =>
                dispatch({ type: 'centerOnWall', id: item.id, space, front: asset?.front ?? null })
              }
            >
              净空居中
            </button>
          </LightboxHint>
        }
      />
      <div
        className="lightbox-parameters"
        ref={parameters}
        onKeyDown={(event) => {
          if (presetsOpen && event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closePresets()
          }
        }}
      >
        <div className="lightbox-controls" inert={presetsOpen}>
          {field(
            '宽度',
            '画面宽度（mm）',
            mToMm(size.w),
            'mm',
            (next) => dimension('w', next),
            <LightboxHint text="选择常规尺寸，按当前横竖方向应用。">
              <button
                ref={presetButton}
                type="button"
                aria-expanded={presetsOpen}
                disabled={item.locked}
                onClick={() => setPresetsOpen(true)}
              >
                常规尺寸
              </button>
            </LightboxHint>,
          )}
          {field(
            '高度',
            '画面高度（mm）',
            mToMm(size.h),
            'mm',
            (next) => dimension('h', next),
            <LightboxHint text="锁定后，输入宽度或高度会按当前比例调整另一项；不影响画布拖拽。">
              <button
                type="button"
                aria-pressed={lockedRatio}
                disabled={item.locked}
                onClick={() => setLockedRatio((value) => !value)}
              >
                {lockedRatio ? <LockKeyhole size={14} /> : <UnlockKeyhole size={14} />}
                {lockedRatio ? '比例已锁' : '锁定比例'}
              </button>
            </LightboxHint>,
          )}
          {field(
            '角度',
            '旋转角度（度）',
            item.rotation,
            '°',
            (next) => dispatch({ type: 'turn', id: item.id, rotation: Number(next) }),
            <div className="lightbox-rotate">
              <LightboxHint text="逆时针旋转 90°">
                <button
                  type="button"
                  className="icon-button"
                  disabled={item.locked}
                  aria-label="逆时针旋转 90°"
                  onClick={() => onRotate(-90)}
                >
                  <RotateCcwSquare size={16} />
                </button>
              </LightboxHint>
              <LightboxHint text="顺时针旋转 90°">
                <button
                  type="button"
                  className="icon-button"
                  disabled={item.locked}
                  aria-label="顺时针旋转 90°"
                  onClick={() => onRotate(90)}
                >
                  <RotateCwSquare size={16} />
                </button>
              </LightboxHint>
            </div>,
          )}
        </div>
        <div
          className={`lightbox-presets${presetsOpen ? ' is-open' : ''}`}
          ref={presets}
          role="group"
          aria-label="常规尺寸"
          aria-hidden={!presetsOpen}
          inert={!presetsOpen}
        >
          <header>
            <span>常规尺寸</span>
            <button
              type="button"
              className="icon-button"
              aria-label="收起常规尺寸"
              onClick={() => closePresets()}
            >
              <X size={14} />
            </button>
          </header>
          {PRESETS.map(([w, h]) => {
            const [width, height] = size.w >= size.h ? [w, h] : [h, w]
            return (
              <button
                key={w}
                data-preset
                type="button"
                disabled={item.locked || mmToM(height) > top}
                aria-pressed={mToMm(size.w) === width && mToMm(size.h) === height}
                onClick={() => {
                  resize(mmToM(width), mmToM(height))
                  closePresets()
                }}
              >
                {width} × {height} mm
              </button>
            )
          })}
        </div>
      </div>
      <div className="lightbox-footer">
        <output>
          {mToMm(size.w)} × {mToMm(size.h)} mm
        </output>
        <LightboxHint text="调整离地高度、水平及垂直位置，查看安装状态。">
          <button type="button" onClick={() => setDialog('position')}>
            位置
          </button>
        </LightboxHint>
      </div>
      {error && (
        <p role="alert" className="error inline">
          {error}
        </p>
      )}
      {dialog === 'upload' && projectId && (
        <LightboxDialog title="自定义灯箱画面" busy={uploadBusy} onClose={() => setDialog(null)}>
          <ModelArtworkEditor
            item={item}
            projectId={projectId}
            dispatch={dispatch}
            onBusyChange={setUploadBusy}
          />
        </LightboxDialog>
      )}
      {dialog === 'position' && (
        <LightboxDialog title="灯箱位置" onClose={() => setDialog(null)}>
          <div className="field-row">
            安装状态
            <output>
              {itemMount(item) === 'embedded'
                ? '内嵌'
                : itemMount(item) === 'wall'
                  ? '贴墙'
                  : '悬空外置'}
            </output>
          </div>
          <label className="field-row">
            离地高度（{itemMount(item) === 'embedded' ? '内嵌' : '墙面'}）
            <CommitInput
              disabled={item.locked}
              step={10}
              min={0}
              value={mToMm(itemElevation(item))}
              onCommit={(next) =>
                dispatch({ type: 'elevate', id: item.id, elevation: mmToM(Number(next)) })
              }
            />
          </label>
          <label className="field-row">
            水平位置
            <CommitInput
              disabled={item.locked}
              step={10}
              value={mToMm(item.cx)}
              onCommit={(next) =>
                dispatch({
                  type: 'move',
                  id: item.id,
                  cx: mmToM(Number(next)),
                  cz: item.cz,
                  snapTo: space,
                  front: asset?.front ?? null,
                })
              }
            />
          </label>
          <label className="field-row">
            垂直位置
            <CommitInput
              disabled={item.locked}
              step={10}
              value={mToMm(item.cz)}
              onCommit={(next) =>
                dispatch({
                  type: 'move',
                  id: item.id,
                  cx: item.cx,
                  cz: mmToM(Number(next)),
                  snapTo: space,
                  front: asset?.front ?? null,
                })
              }
            />
          </label>
          <p className="hint">单位 mm。吸附到低于 1.6 米的墙时自动居中；可手动调整离地高度。</p>
        </LightboxDialog>
      )}
    </div>
  )
}
