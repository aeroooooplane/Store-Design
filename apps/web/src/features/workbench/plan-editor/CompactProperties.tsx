import { useState, type ComponentProps, type ReactNode } from 'react'
import {
  Copy,
  Trash2,
  RotateCcwSquare,
  RotateCwSquare,
  LockKeyhole,
  UnlockKeyhole,
} from 'lucide-react'
import {
  advertisingScreenName,
  isDisplayPanel,
  isCustomLogo,
  customLogoAsset,
  DEFAULT_LOGO_TEXT,
  customLogoProblem,
  MAX_LOGO_CHARACTERS,
  itemElevation,
  itemMount,
  mToMm,
  mmToM,
  supportsModelArtwork,
} from '@store/shared'
import { CommitInput } from '../../../components/CommitInput.tsx'
import { ItemFunctionIcon } from '../../../components/StoreIcons.tsx'
import { LightboxDialog } from '../lightbox/LightboxDialog.tsx'
import { ModelArtworkEditor } from '../model-artwork/ModelArtworkEditor.tsx'
import { wallClearanceCenter } from './wall-clearance.ts'
import type { PropertiesPanel } from './PropertiesPanel.tsx'
import { PositionOverlay } from './PositionOverlay.tsx'
import './compact-properties.css'

export function CompactProperties(p: ComponentProps<typeof PropertiesPanel>) {
  const {
    selected: item,
    fixture,
    space,
    dispatch,
    onRotate,
    assetMap,
    projectId,
    layout,
    onDuplicate,
  } = p
  const [locked, setLocked] = useState(true),
    [upload, setUpload] = useState(false),
    [busy, setBusy] = useState(false)
  const logo = item && isCustomLogo(item)
  const asset = item
    ? logo
      ? customLogoAsset(item.logoText ?? DEFAULT_LOGO_TEXT)
      : assetMap.get(item.assetId ?? '')
    : undefined
  const screen = asset && advertisingScreenName(asset.id)
  const compactPosition = item?.function === 'signage' || Boolean(screen)
  const field = (
    label: string,
    value: number,
    commit: (v: number) => void,
    action: ReactNode = null,
    unit = 'mm',
  ) => (
    <div className="cp-row">
      <label>
        <span>{label}</span>
        <span className="cp-value">
          <CommitInput
            aria-label={label}
            value={value}
            step={unit === 'mm' ? 10 : 1}
            disabled={item?.locked}
            onCommit={(v) => {
              const n = Number(v)
              if (Number.isFinite(n)) commit(n)
            }}
          />
          <span>{unit}</span>
        </span>
      </label>
      {action}
    </div>
  )
  const rotations = (rotate: (n: 90 | -90) => void) => (
    <div className="cp-pair">
      {([-90, 90] as const).map((n) => (
        <button
          key={n}
          type="button"
          disabled={item?.locked}
          aria-label={n < 0 ? '逆时针旋转 90°' : '顺时针旋转 90°'}
          title={n < 0 ? '逆时针旋转 90°' : '顺时针旋转 90°'}
          onClick={() => rotate(n)}
        >
          {n < 0 ? <RotateCcwSquare size={16} /> : <RotateCwSquare size={16} />}
        </button>
      ))}
    </div>
  )
  const tools = (
    <div className="cp-tools">
      {item && (
        <button
          type="button"
          aria-label="复制同款"
          title="复制同款（Ctrl+D）"
          disabled={item.locked || !onDuplicate}
          onClick={onDuplicate}
        >
          <Copy size={16} />
        </button>
      )}
      <button
        type="button"
        aria-label="删除道具"
        title="删除（Delete）"
        disabled={item?.locked}
        onClick={() => dispatch({ type: 'remove', id: (item ?? fixture)!.id })}
      >
        <Trash2 size={16} />
      </button>
    </div>
  )
  if (!item && fixture) {
    const long = fixture.w >= fixture.d ? 'w' : 'd',
      short = long === 'w' ? 'd' : 'w'
    const edit = (key: 'w' | 'd' | 'h', n: number) => {
      if (n > 0 && mmToM(n) !== fixture[key])
        dispatch({ type: 'updateFixture', id: fixture.id, patch: { [key]: mmToM(n) }, group: null })
    }
    return (
      <div className="wb-card properties compact-properties">
        <div className="properties-head">
          <h3>空心隔板</h3>
          {tools}
        </div>
        {field('长度', mToMm(fixture[long]), (v) => edit(long, v))}
        {field('宽度', mToMm(fixture[short]), (v) => edit(short, v))}
        {field(
          '高度',
          mToMm(fixture.h),
          (v) => edit('h', v),
          <div className="cp-pair">
            <button
              type="button"
              aria-pressed={fixture.h === space.height}
              onClick={() => edit('h', mToMm(space.height))}
            >
              通高
            </button>
            <button type="button" aria-pressed={fixture.h === 1.2} onClick={() => edit('h', 1200)}>
              矮墙
            </button>
          </div>,
        )}
        {field(
          '角度',
          p.fixtureRotationPreview ?? fixture.rotation ?? 0,
          (v) => dispatch({ type: 'turnFixture', id: fixture.id, rotation: v }),
          rotations((n) =>
            dispatch({
              type: 'turnFixture',
              id: fixture.id,
              rotation: (fixture.rotation ?? 0) + n,
            }),
          ),
          '°',
        )}
      </div>
    )
  }
  if (!item) return null
  const move = (axis: 'cx' | 'cz', n: number) =>
    dispatch({
      type: 'move',
      id: item.id,
      cx: axis === 'cx' ? mmToM(n) : item.cx,
      cz: axis === 'cz' ? mmToM(n) : item.cz,
      ...(screen ? { snapTo: space, front: asset?.front ?? null } : {}),
    })
  const position = (
    <PositionOverlay disabled={item.locked}>
      {field('水平位置', mToMm(item.cx), (v) => move('cx', v))}
      {field('垂直位置', mToMm(item.cz), (v) => move('cz', v))}
    </PositionOverlay>
  )
  const clearance = isDisplayPanel(item)
    ? wallClearanceCenter(
        item,
        space,
        layout?.items ?? [item],
        layout?.fixtures,
        asset?.front ?? null,
      )
    : null
  const dimension = (axis: 'width' | 'height', n: number) => {
    if (n > 0)
      dispatch({
        type: 'resizeLogo',
        id: item.id,
        width: axis === 'width' ? mmToM(n) : undefined,
        height: axis === 'height' ? mmToM(n) : undefined,
        locked,
        asset: asset!,
        space,
      })
  }
  return (
    <div
      className={`wb-card properties compact-properties${!logo && item.function === 'signage' ? ' standard-signage' : ''}`}
      aria-label="选中道具"
    >
      <div className="properties-head">
        <h3 className="with-cat">
          <ItemFunctionIcon fn={item.function} name={item.name} size={18} />
          {screen ? '广告机' : (asset?.name ?? item.name)}
        </h3>
        {tools}
      </div>
      {logo && (
        <input
          aria-label="LOGO文字"
          type="text"
          maxLength={MAX_LOGO_CHARACTERS}
          defaultValue={item.logoText ?? DEFAULT_LOGO_TEXT}
          disabled={item.locked}
          onBlur={(e) => {
            const problem = customLogoProblem(e.target.value)
            e.target.setCustomValidity(problem ?? '')
            if (problem) e.target.reportValidity()
            else dispatch({ type: 'setLogoText', id: item.id, text: e.target.value })
          }}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
        />
      )}
      {screen && (
        <div className="cp-top">
          <select
            aria-label="广告机尺寸"
            value={asset.id}
            disabled={item.locked}
            onChange={(e) => {
              const next = assetMap.get(e.target.value)
              if (next)
                dispatch({
                  type: 'setScreenSize',
                  id: item.id,
                  asset: next,
                  spaceHeight: space.height,
                })
            }}
          >
            {['asset-3021147', 'asset-11479197', 'asset-11525433', 'asset-2500908'].map((id) => {
              const a = assetMap.get(id)
              return (
                a && (
                  <option key={id} value={id}>
                    {advertisingScreenName(id)?.replace('广告机', '')}
                  </option>
                )
              )
            })}
          </select>
          <button
            type="button"
            className="cp-custom"
            disabled={item.locked || !projectId}
            onClick={() => setUpload(true)}
          >
            自定义
          </button>
        </div>
      )}
      {screen && (
        <div className="cp-top">
          <div className="cp-pair">
            {(['landscape', 'portrait'] as const).map((o) => (
              <button
                type="button"
                key={o}
                aria-pressed={item.h > asset.footprint.h === (o === 'portrait')}
                disabled={item.locked}
                onClick={() =>
                  dispatch({
                    type: 'setScreenOrientation',
                    id: item.id,
                    asset: asset,
                    orientation: o,
                    spaceHeight: space.height,
                  })
                }
              >
                {o === 'landscape' ? '横版' : '竖版'}
              </button>
            ))}
          </div>
          <button
            type="button"
            title={
              clearance && 'reason' in clearance ? clearance.reason : '按墙面净空居中，保留高度'
            }
            disabled={item.locked || !clearance || 'reason' in clearance}
            onClick={() =>
              dispatch({ type: 'centerOnWall', id: item.id, space, front: asset?.front ?? null })
            }
          >
            净空居中
          </button>
        </div>
      )}
      {!screen && clearance && (
        <button
          type="button"
          disabled={item.locked || 'reason' in clearance}
          title={'reason' in clearance ? clearance.reason : '净空居中'}
          onClick={() =>
            dispatch({ type: 'centerOnWall', id: item.id, space, front: asset?.front ?? null })
          }
        >
          净空居中
        </button>
      )}
      {!screen && supportsModelArtwork(item) && projectId && (
        <button type="button" disabled={item.locked} onClick={() => setUpload(true)}>
          自定义画面
        </button>
      )}
      <div className="cp-zone">
        {logo && asset && (
          <>
            {field(
              '宽度',
              mToMm(Math.round(item.rotation / 90) % 2 ? item.d : item.w),
              (v) => dimension('width', v),
              <button
                type="button"
                disabled={item.locked}
                onClick={() =>
                  dispatch({
                    type: 'scale',
                    id: item.id,
                    asset,
                    scale: 1,
                    space,
                    front: asset.front,
                  })
                }
              >
                原始尺寸
              </button>,
            )}
            {field(
              '高度',
              mToMm(item.h),
              (v) => dimension('height', v),
              <button
                type="button"
                disabled={item.locked}
                aria-pressed={locked}
                onClick={() => setLocked(!locked)}
              >
                {locked ? <LockKeyhole size={14} /> : <UnlockKeyhole size={14} />}锁定比例
              </button>,
            )}
          </>
        )}
        {!logo &&
          !screen &&
          item.function === 'signage' &&
          asset &&
          field(
            '宽度',
            mToMm(asset.footprint.w * (item.scale ?? 1)),
            (v) =>
              dispatch({
                type: 'scale',
                id: item.id,
                asset,
                scale: mmToM(v) / asset.footprint.w,
                space,
                front: asset.front,
              }),
            <button
              type="button"
              onClick={() =>
                dispatch({ type: 'scale', id: item.id, asset, scale: 1, space, front: asset.front })
              }
              disabled={item.locked}
            >
              原始尺寸
            </button>,
          )}
        {!logo &&
          !screen &&
          asset?.category === '信息化物料' &&
          (asset.installation === 'wall' || asset.installation === 'embedded') && (
            <div className="cp-pair">
              {(['wall', 'embedded'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={item.locked}
                  aria-pressed={itemMount(item) === m}
                  onClick={() =>
                    dispatch({ type: 'setMount', id: item.id, mount: m, space, front: asset.front })
                  }
                >
                  {m === 'wall' ? '贴墙' : '内嵌'}
                </button>
              ))}
            </div>
          )}
        {!compactPosition && (
          <>
            {field('水平位置', mToMm(item.cx), (v) => move('cx', v))}
            {field('垂直位置', mToMm(item.cz), (v) => move('cz', v))}
            {item.function === 'unboxing_table' && !item.placeholder && (
              <div className="cp-row">
                <button
                  style={{ gridColumn: 2 }}
                  type="button"
                  disabled={item.locked}
                  aria-pressed={Boolean(item.hideStools)}
                  onClick={() => dispatch({ type: 'toggleStools', id: item.id })}
                >
                  {item.hideStools ? '显示坐凳' : '隐藏坐凳'}
                </button>
              </div>
            )}
          </>
        )}
        {field(
          '角度',
          item.rotation,
          (v) => dispatch({ type: 'turn', id: item.id, rotation: v }),
          rotations(onRotate),
          '°',
        )}
        {itemMount(item) !== 'floor'
          ? field(
              '离地',
              mToMm(itemElevation(item)),
              (v) => {
                if (v >= 0) dispatch({ type: 'elevate', id: item.id, elevation: mmToM(v) })
              },
              compactPosition ? position : null,
            )
          : compactPosition
            ? position
            : null}
      </div>
      {upload && projectId && (
        <LightboxDialog title="自定义画面" busy={busy} onClose={() => setUpload(false)}>
          <ModelArtworkEditor
            item={item}
            projectId={projectId}
            dispatch={dispatch}
            onBusyChange={setBusy}
          />
        </LightboxDialog>
      )}
    </div>
  )
}
