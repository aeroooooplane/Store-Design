import { useId } from 'react'
import type { Dispatch, ReactNode } from 'react'
import {
  MAX_ITEM_SCALE,
  MIN_ITEM_SCALE,
  advertisingScreenName,
  isWallArt,
  isDisplayPanel,
  wallArtSize,
  itemElevation,
  itemMount,
  mmToM,
  mToMm,
  normalizeRotation,
  roundM,
  isCustomLogo,
  customLogoAsset,
  customLogoProblem,
  DEFAULT_LOGO_TEXT,
  MAX_LOGO_CHARACTERS,
  supportsModelArtwork,
} from '@store/shared'
import type { Asset, Fixture, Installation, Layout, LayoutItem, Market, Space } from '@store/shared'
import type { EditorAction } from '../editor-state.ts'
import { screenOrientationChange } from '../editor-state.ts'
import { RotateCcwSquare, RotateCwSquare, Trash2 } from 'lucide-react'
import { ItemFunctionIcon } from '../../../components/StoreIcons.tsx'
import { wallClearanceCenter } from './wall-clearance.ts'
import { CommitInput } from '../../../components/CommitInput.tsx'
import { ModelArtworkEditor } from '../model-artwork/ModelArtworkEditor.tsx'
import { LightboxFields } from '../lightbox/LightboxFields.tsx'

interface PropertiesPanelProps {
  layout?: Layout | undefined
  projectId?: string | undefined
  market?: Market | undefined
  selected: LayoutItem | null
  /** The selected 空心隔板, when a partition rather than a prop is selected. */
  fixture?: Fixture | null | undefined
  fixtureRotationPreview?: number | undefined
  assetMap: Map<string, Asset>
  /** The space, to put a piece switched between 贴墙 and 内嵌 onto or into its wall. */
  space: Space
  dispatch: Dispatch<EditorAction>
  onRotate: (by: 90 | -90) => void
  onDuplicate?: (() => void) | undefined
  copiedFurnitureName?: string | undefined
}

const ELEVATION_LABELS: Record<Installation, string> = {
  floor: '离地高度',
  wall: '离地高度（墙面）',
  ceiling: '离地高度（吊挂）',
  embedded: '离地高度（内嵌）',
}

/** A 空心隔板: its size, height and position, each typed in millimetres. */
function FixtureFields({
  fixture,
  spaceHeight,
  dispatch,
  rotationPreview,
}: {
  fixture: Fixture
  spaceHeight: number
  dispatch: Dispatch<EditorAction>
  rotationPreview: number | undefined
}) {
  const idPrefix = useId()
  const rotation = fixture.rotation ?? 0
  const fullHeight = roundM(spaceHeight)
  const field = (label: string, key: 'w' | 'd' | 'h' | 'cx' | 'cz', action?: ReactNode) => {
    const id = idPrefix + '-' + key
    return (
      <div className="field-row">
        <label htmlFor={id}>{label}</label>
        <CommitInput
          id={id}
          key={fixture.id}
          step={10}
          value={mToMm(fixture[key])}
          onCommit={(value) =>
            dispatch({
              type: 'updateFixture',
              id: fixture.id,
              patch: { [key]: mmToM(Number(value)) },
            })
          }
        />
        {action}
      </div>
    )
  }
  return (
    <>
      <div className="properties-head">
        <h3>空心隔板</h3>
        <button
          type="button"
          className="icon-button"
          aria-label="删除空心隔板"
          title="删除（Delete）"
          onClick={() => dispatch({ type: 'remove', id: fixture.id })}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      {field('长度', 'w')}
      {field('进深', 'd')}
      <label className="field-row">
        旋转角度（度）
        {rotationPreview !== undefined ? (
          <input type="number" readOnly value={rotationPreview} />
        ) : (
          <CommitInput
            key={fixture.id}
            step={0.1}
            value={rotation}
            onCommit={(value) => {
              const next = normalizeRotation(Number(value))
              dispatch({ type: 'turnFixture', id: fixture.id, rotation: next })
            }}
          />
        )}
      </label>
      {field(
        '高度',
        'h',
        <button
          type="button"
          onClick={() => {
            if (fixture.h === fullHeight) return
            dispatch({
              type: 'updateFixture',
              id: fixture.id,
              patch: { h: fullHeight },
              group: null,
            })
          }}
        >
          设为通高
        </button>,
      )}
      {field('水平位置', 'cx')}
      {field('垂直位置', 'cz')}
      <p className="hint">拖动隔板可移动，拖边可改尺寸，拖圆形手柄可旋转。按住 Alt 暂停吸附。</p>
    </>
  )
}

function WallArtFields({
  item,
  space,
  dispatch,
}: {
  item: LayoutItem
  space: Space
  dispatch: Dispatch<EditorAction>
}) {
  const size = wallArtSize(item)
  return (
    <>
      {(['w', 'h'] as const).map((key) => (
        <label className="field-row" key={`${item.id}:${key}`}>
          {key === 'w' ? '画面宽度（mm）' : '画面高度（mm）'}
          <CommitInput
            min={1}
            max={50000}
            step={1}
            value={mToMm(size[key])}
            onCommit={(next) => {
              const value = Number(next)
              if (value < 1 || value > 50000) return
              dispatch({
                type: 'resizeWallArt',
                id: item.id,
                width: key === 'w' ? mmToM(value) : size.w,
                height: key === 'h' ? mmToM(value) : size.h,
                space,
              })
            }}
          />
        </label>
      ))}
      <p className="hint">宽高可分别调整；平面拖动两端改宽，三维拖动角点改宽高。</p>
    </>
  )
}

/** The selected prop: size, position and rotation, or how to edit when nothing is selected. */
export function PropertiesPanel({
  layout,
  projectId,
  market = 'domestic',
  selected,
  fixture,
  fixtureRotationPreview,
  assetMap,
  space,
  dispatch,
  onRotate,
  onDuplicate,
  copiedFurnitureName,
}: PropertiesPanelProps) {
  const asset =
    selected && isCustomLogo(selected)
      ? customLogoAsset(selected.logoText ?? DEFAULT_LOGO_TEXT)
      : selected?.assetId
        ? assetMap.get(selected.assetId)
        : undefined
  const clearance =
    selected && isDisplayPanel(selected)
      ? wallClearanceCenter(
          selected,
          space,
          layout?.items ?? [selected],
          layout?.fixtures,
          asset?.front ?? null,
        )
      : null
  const screenName = advertisingScreenName(asset?.id)
  const name = screenName ?? asset?.name ?? selected?.name
  const automaticMount = selected && isDisplayPanel(selected)
  // Screens and light boxes (信息化物料) may hang on the wall or be built into it (N1, 10-15);
  // LOGOs only hang on it.
  const switchable =
    !automaticMount &&
    asset?.category === '信息化物料' &&
    (asset.installation === 'wall' || asset.installation === 'embedded')
  // LOGO may be resized uniformly (10-15): the width is typed, depth and height follow.
  const resizable = selected?.function === 'signage' && !selected.locked
  if (!selected && fixture)
    return (
      <div className="wb-card properties" aria-label="选中道具">
        <FixtureFields
          fixture={fixture}
          spaceHeight={space.height}
          dispatch={dispatch}
          rotationPreview={fixtureRotationPreview}
        />
      </div>
    )
  return (
    <div className="wb-card properties" aria-label="选中道具">
      {selected ? (
        <>
          <div className="properties-head">
            <h3 className="with-cat">
              <ItemFunctionIcon fn={selected.function} name={name ?? selected.name} size={18} />
              {name}
            </h3>
            <button
              type="button"
              className="icon-button"
              aria-label="删除道具"
              title="删除（Delete）"
              onClick={() => dispatch({ type: 'remove', id: selected.id })}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
          {onDuplicate && (
            <button
              type="button"
              title="复制同款（Ctrl+D）"
              aria-keyshortcuts="Control+D Meta+D"
              onClick={onDuplicate}
            >
              复制同款
            </button>
          )}
          {onDuplicate && <p className="hint">Ctrl+C 复制 · Ctrl+V 粘贴 · Ctrl+D 复制同款</p>}
          {clearance && (
            <div role="group" aria-label="墙面净空居中">
              <button
                type="button"
                disabled={'reason' in clearance}
                onClick={() =>
                  dispatch({
                    type: 'centerOnWall',
                    id: selected.id,
                    space,
                    front: asset?.front ?? null,
                  })
                }
              >
                净空居中
              </button>
              <p className="hint">
                {'reason' in clearance
                  ? clearance.reason
                  : '按当前墙面左右内容之间的净空居中（净空 ' +
                    mToMm(clearance.length) +
                    ' mm），高度和朝向不变。'}
              </p>
            </div>
          )}
          {isWallArt(selected) && market === 'domestic' && (
            <LightboxFields item={selected} space={space} dispatch={dispatch} />
          )}
          {projectId && supportsModelArtwork(selected) && (
            <ModelArtworkEditor
              key={selected.id}
              projectId={projectId}
              item={selected}
              dispatch={dispatch}
            />
          )}
          {screenName && asset && ['embedded', 'wall', 'ceiling'].includes(itemMount(selected)) && (
            <div className="field-row">
              屏幕方向
              <span className="tabs" role="group" aria-label="屏幕方向">
                {(['landscape', 'portrait'] as const).map((orientation) => {
                  const next = screenOrientationChange(selected, asset, orientation, space.height)
                  const portrait = selected.h > asset.footprint.h
                  return (
                    <button
                      key={orientation}
                      type="button"
                      aria-pressed={portrait === (orientation === 'portrait')}
                      disabled={!next}
                      title={
                        !next && !selected.locked
                          ? '切换后会超出地面或层高，请先调整离地高度'
                          : undefined
                      }
                      onClick={() =>
                        dispatch({
                          type: 'setScreenOrientation',
                          id: selected.id,
                          asset,
                          orientation,
                          spaceHeight: space.height,
                        })
                      }
                    >
                      {orientation === 'landscape' ? '横版' : '竖版'}
                    </button>
                  )
                })}
              </span>
            </div>
          )}
          <div className="field-row">
            道具尺寸
            <output>
              {mToMm(selected.w)} × {mToMm(selected.d)} × {mToMm(selected.h)} mm
              {selected.placeholder ? '（占位）' : ''}
            </output>
          </div>
          {resizable && isWallArt(selected) && (
            <WallArtFields item={selected} space={space} dispatch={dispatch} />
          )}
          {isCustomLogo(selected) && (
            <label className="field-row">
              LOGO文字
              <input
                key={`${selected.id}:${selected.logoText}`}
                type="text"
                maxLength={MAX_LOGO_CHARACTERS}
                defaultValue={selected.logoText ?? DEFAULT_LOGO_TEXT}
                disabled={selected.locked}
                onInput={(e) => e.currentTarget.setCustomValidity('')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
                onBlur={(e) => {
                  const problem = customLogoProblem(e.currentTarget.value)
                  e.currentTarget.setCustomValidity(problem ?? '')
                  if (problem) {
                    e.currentTarget.reportValidity()
                    return
                  }
                  dispatch({ type: 'setLogoText', id: selected.id, text: e.currentTarget.value })
                }}
              />
            </label>
          )}
          {resizable && !isWallArt(selected) && asset && (
            <>
              <label className="field-row">
                宽度（等比缩放）
                <CommitInput
                  key={selected.id}
                  step={10}
                  min={mToMm(asset.footprint.w * MIN_ITEM_SCALE)}
                  max={mToMm(asset.footprint.w * MAX_ITEM_SCALE)}
                  value={mToMm(asset.footprint.w * (selected.scale ?? 1))}
                  onCommit={(value) =>
                    dispatch({
                      type: 'scale',
                      id: selected.id,
                      asset,
                      scale: mmToM(Number(value)) / asset.footprint.w,
                      space,
                      front: asset.front,
                    })
                  }
                />
              </label>
              <div className="field-row">
                缩放
                <output>{Math.round((selected.scale ?? 1) * 100)}%</output>
                <button
                  type="button"
                  disabled={(selected.scale ?? 1) === 1}
                  onClick={() =>
                    dispatch({
                      type: 'scale',
                      id: selected.id,
                      asset,
                      scale: 1,
                      space,
                      front: asset.front,
                    })
                  }
                >
                  原始尺寸
                </button>
              </div>
            </>
          )}
          {switchable && (
            <div className="field-row">
              安装方式
              <span className="tabs" role="group" aria-label="安装方式">
                {(['wall', 'embedded'] as const).map((mount) => (
                  <button
                    key={mount}
                    type="button"
                    aria-pressed={itemMount(selected) === mount}
                    onClick={() =>
                      dispatch({
                        type: 'setMount',
                        id: selected.id,
                        mount,
                        space,
                        front: asset?.front ?? null,
                      })
                    }
                  >
                    {mount === 'wall' ? '贴墙' : '内嵌'}
                  </button>
                ))}
              </span>
            </div>
          )}
          {automaticMount && (
            <div className="field-row">
              安装状态
              <output>
                {itemMount(selected) === 'embedded'
                  ? '内嵌'
                  : itemMount(selected) === 'wall'
                    ? '贴墙'
                    : '悬空外置'}
              </output>
            </div>
          )}
          {itemMount(selected) !== 'floor' && (
            <label className="field-row">
              {ELEVATION_LABELS[itemMount(selected)]}
              <CommitInput
                key={selected.id}
                step={10}
                min={0}
                value={mToMm(itemElevation(selected))}
                onCommit={(value) =>
                  dispatch({
                    type: 'elevate',
                    id: selected.id,
                    elevation: mmToM(Number(value)),
                  })
                }
              />
            </label>
          )}
          {automaticMount && (
            <p className="hint">吸附到低于 1.6 米的墙时自动居中；可手动修改离地高度。</p>
          )}
          <label className="field-row">
            水平位置
            <CommitInput
              key={selected.id}
              step={10}
              value={mToMm(selected.cx)}
              onCommit={(value) =>
                dispatch({
                  type: 'move',
                  id: selected.id,
                  cx: mmToM(Number(value)),
                  cz: selected.cz,
                  ...(automaticMount ? { snapTo: space, front: asset?.front ?? null } : {}),
                })
              }
            />
          </label>
          <label className="field-row">
            垂直位置
            <CommitInput
              key={selected.id}
              step={10}
              value={mToMm(selected.cz)}
              onCommit={(value) =>
                dispatch({
                  type: 'move',
                  id: selected.id,
                  cx: selected.cx,
                  cz: mmToM(Number(value)),
                  ...(automaticMount ? { snapTo: space, front: asset?.front ?? null } : {}),
                })
              }
            />
          </label>
          <div className="field-row">
            旋转角度
            <CommitInput
              key={selected.id}
              step={1}
              min={0}
              max={359.9}
              aria-label="旋转角度（度）"
              className="angle-input"
              value={selected.rotation}
              disabled={selected.locked}
              onCommit={(value) =>
                dispatch({ type: 'turn', id: selected.id, rotation: Number(value) })
              }
            />
            °
            <span className="history-buttons">
              <button
                type="button"
                className="icon-button"
                aria-label="逆时针旋转 90°"
                onClick={() => onRotate(-90)}
              >
                <RotateCcwSquare size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="顺时针旋转 90°"
                onClick={() => onRotate(90)}
              >
                <RotateCwSquare size={16} aria-hidden="true" />
              </button>
            </span>
          </div>
        </>
      ) : (
        <>
          <h3>选中道具</h3>
          <p className="hint">
            点击道具选中；拖动移动（靠近墙或道具会吸附，按住 Alt 关闭），方向键微调 10 mm（Shift 100
            mm），R 旋转 90°，拖动道具背后的圆形手柄可转任意角度（靠近墙会吸附平行或垂直，按住 Alt
            关闭），Delete 删除。墙面 LOGO、画面拖到墙边会自动贴墙并朝向店内。
          </p>
        </>
      )}
      {copiedFurnitureName && (
        <p className="hint" role="status">
          已复制「{copiedFurnitureName}」，按 Ctrl+V 粘贴。
        </p>
      )}
    </div>
  )
}
