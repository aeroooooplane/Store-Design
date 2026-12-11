import type { ReactNode } from 'react'
import { Trash2, X } from 'lucide-react'
import { mToMm, mmToM, normalizeRotation, roundM } from '@store/shared'
import type { Fixture, SiStyle, WallBaseFinish } from '@store/shared'
import {
  HardscapeNumberField,
  HardscapeSection,
} from '../../hardscape-properties/HardscapePropertiesCard.tsx'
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
  siStyle,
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
  function dimension(label: string, key: keyof WallBaseDimensions, action?: ReactNode) {
    return (
      <HardscapeNumberField
        key={fixtureName + key}
        label={label}
        step={10}
        value={mToMm(fixture[key])}
        action={action}
        onCommit={(value) => onPatch({ [key]: mmToM(Number(value)) })}
      />
    )
  }
  return (
    <section className="wb-card hardscape-card" aria-label="墙面基层参数">
      <header className="hardscape-head">
        <h3>{label}</h3>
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
      <HardscapeSection title="尺寸与位置">
        {dimension('长度', 'w')}
        {dimension('进深', 'd')}
        {dimension(
          '高度',
          'h',
          <button
            type="button"
            disabled={fixture.h === fullHeight}
            onClick={() => onPatch({ h: fullHeight })}
          >
            设为通高
          </button>,
        )}
        {dimension('中心 X', 'cx')}
        {dimension('中心 Y', 'cz')}
        <HardscapeNumberField
          label="旋转角度"
          unit="°"
          value={rotationPreview ?? fixture.rotation ?? 0}
          step={0.1}
          readOnly={rotationPreview !== undefined}
          onCommit={(value) => onRotate(normalizeRotation(Number(value)))}
        />
      </HardscapeSection>
      <WallBaseOutlineFields
        fixture={fixture}
        siStyle={siStyle}
        onFinish={onFinish}
        editor={editor}
      />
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
