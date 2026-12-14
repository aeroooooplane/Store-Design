import { useRef } from 'react'
import { WallElevation } from './WallElevation.tsx'
import { fixtureOutline, wallBaseFinishAppearance, DEFAULT_WALL_BASE_FINISH } from '@store/shared'
import type { ReactNode } from 'react'
import './wall-card.css'
import { Trash2, X } from 'lucide-react'
import { mToMm, mmToM, normalizeRotation, roundM } from '@store/shared'
import type { Fixture, SiStyle, WallBaseFinish } from '@store/shared'
import { HardscapeNumberField } from '../../hardscape-properties/HardscapePropertiesCard.tsx'
import { WallBaseOutlineFields } from './WallBaseOutlineFields.tsx'
import type { WallBaseOutlineEditor } from './WallBaseOutlineFields.tsx'

export type WallBaseDimensions = Pick<Fixture, 'w' | 'd' | 'h' | 'cx' | 'cz'>

interface Props {
  fixture: Fixture
  label?: string | undefined
  siStyle?: SiStyle | undefined
  editor: WallBaseOutlineEditor
  spaceHeight: number
  rotationPreview?: number | undefined
  problem?: string | undefined
  onResolveProblem?: (() => void) | undefined
  problemAction?: string | undefined
  onPatch: (patch: Partial<WallBaseDimensions>) => void
  onRotate: (angle: number) => void
  onFinish: (finish: WallBaseFinish) => void
  onDelete: () => void
  onDeselect: () => void
}

export function WallBasePropertiesCard({
  fixture,
  label = '墙面基层',
  siStyle = 'SI1.0',
  editor,
  spaceHeight,
  rotationPreview,
  problem,
  onResolveProblem,
  problemAction = '重试保存',
  onPatch,
  onRotate,
  onFinish,
  onDelete,
  onDeselect,
}: Props) {
  const fixtureName = fixture.id
  const fullHeight = roundM(spaceHeight)
  const tall = mToMm(fixture.h) === mToMm(fullHeight)
  const last = useRef<number | null>(null)
  const finish = fixture.finish ?? DEFAULT_WALL_BASE_FINISH
  const appearance = (value: WallBaseFinish) => wallBaseFinishAppearance(siStyle, value).color
  const material = (value: WallBaseFinish) =>
    value === 'matte_white_gypsum'
      ? '白色磨砂石膏板'
      : siStyle === 'SI1.0'
        ? 'SI1.0 灰色铝塑板'
        : 'SI2.0 黑色铝塑板'
  function height(h: number) {
    if (h > 0 && h < fullHeight) last.current = h
    onPatch({ h })
  }
  function toggleHeight() {
    if (!tall) {
      if (fixture.h < fullHeight) last.current = fixture.h
      height(fullHeight)
    } else height(Math.min(last.current ?? 1.2, roundM(fullHeight - 0.01)))
  }
  function dimension(label: string, key: keyof WallBaseDimensions, action?: ReactNode) {
    return (
      <HardscapeNumberField
        key={fixtureName + label}
        label={label}
        step={10}
        value={mToMm(fixture[key])}
        action={action}
        onCommit={(value) =>
          key === 'h' ? height(mmToM(Number(value))) : onPatch({ [key]: mmToM(Number(value)) })
        }
      />
    )
  }
  return (
    <section className="wb-card hardscape-card wall-card" aria-label="墙面基层参数">
      <header className="hardscape-head">
        <h3>{label}</h3>
        <button
          type="button"
          onClick={editor.onToggle}
          aria-pressed={editor.editing}
          title={editor.editing ? '按当前朝向恢复外接矩形，可撤销' : '拖动节点或边，双击边校正角度'}
        >
          {editor.editing ? '常规矩形' : '自由编辑'}
        </button>
        <button type="button" className="icon-button" aria-label="删除墙面基层" onClick={onDelete}>
          <Trash2 size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="取消选中墙面基层"
          onClick={onDeselect}
        >
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="hardscape-fields">
        {editor.editing ? (
          <WallBaseOutlineFields editor={editor} />
        ) : (
          <>
            {dimension('长度', fixture.w >= fixture.d ? 'w' : 'd')}
            {dimension('宽度', fixture.w >= fixture.d ? 'd' : 'w')}
          </>
        )}
        {dimension(
          '高度',
          'h',
          <button type="button" className="wall-height" onClick={toggleHeight}>
            {tall ? '设为矮墙' : '设为通高'}
          </button>,
        )}

        <HardscapeNumberField
          label="角度"
          action={
            <div role="group" aria-label="材质" className="wall-base-finishes">
              {(['si_aluminum', 'matte_white_gypsum'] as const).map((value) => (
                <button
                  type="button"
                  key={value}
                  className="wall-base-swatch"
                  title={material(value)}
                  aria-label={material(value)}
                  aria-pressed={finish === value}
                  style={{ backgroundColor: appearance(value) }}
                  onClick={() => onFinish(value)}
                />
              ))}
            </div>
          }
          unit="°"
          value={rotationPreview ?? fixture.rotation ?? 0}
          step={0.1}
          readOnly={rotationPreview !== undefined}
          onCommit={(value) => onRotate(normalizeRotation(Number(value)))}
        />
      </div>
      <WallElevation
        points={
          editor.editing
            ? editor.points
            : fixtureOutline({ ...fixture, rotation: rotationPreview ?? fixture.rotation })
        }
        height={fixture.h}
        ceiling={spaceHeight}
        name={material(finish)}
        color={appearance(finish)}
      />
      {editor.error && (
        <p className="wall-base-outline-error" role="alert">
          {editor.error}
        </p>
      )}
      {problem && (
        <p className="wall-base-outline-error" role="alert">
          {problem}{' '}
          {onResolveProblem && (
            <button type="button" onClick={onResolveProblem}>
              {problemAction}
            </button>
          )}
        </p>
      )}
    </section>
  )
}
