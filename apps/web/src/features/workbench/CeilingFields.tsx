import {
  CeilingKindSchema,
  ceilingChoices,
  ceilingLabel,
  effectiveCeiling,
  recommendedCeiling,
} from '@store/shared'
import type { ShopType, SiStyle, Space } from '@store/shared'
import {
  HardscapeNumberField,
  HardscapeSection,
  HardscapeSelectField,
} from '../hardscape-properties/HardscapePropertiesCard.tsx'

export function CeilingFields({
  space,
  shop,
  si,
  change,
}: {
  space: Space
  shop: ShopType
  si: SiStyle
  change: (edit: (current: Space) => Space) => void
}) {
  const choices = ceilingChoices(shop)
  const kind = effectiveCeiling(space, shop, si)
  const layout = space.ceilingLayout
  const direction = layout?.angle === undefined ? (layout?.direction ?? '') : 'manual'
  const updateLayout = (patch: NonNullable<Space['ceilingLayout']>) =>
    change((current) => ({
      ...current,
      ceilingLayout: { ...current.ceilingLayout, ...patch },
    }))
  return (
    <HardscapeSection title="天花参数">
      <HardscapeSelectField
        label="天花类型"
        value={space.ceiling ?? ''}
        onChange={(event) => {
          const parsed = CeilingKindSchema.safeParse(event.target.value)
          change((current) => {
            const next = { ...current }
            if (parsed.success && choices.includes(parsed.data)) next.ceiling = parsed.data
            else delete next.ceiling
            return next
          })
        }}
      >
        <option value="">自动 · {ceilingLabel(recommendedCeiling(space, shop, si), si)}</option>
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {ceilingLabel(choice, si)}
          </option>
        ))}
      </HardscapeSelectField>
      {kind !== 'none' && (
        <>
          <HardscapeSelectField
            label="天花方向"
            value={direction}
            onChange={(event) => {
              const choice = event.currentTarget.value
              if (choice === 'manual') updateLayout({ direction: undefined, angle: 0 })
              else if (choice === 'parallel' || choice === 'perpendicular')
                updateLayout({ direction: choice, angle: undefined })
              else updateLayout({ direction: undefined, angle: undefined })
            }}
          >
            <option value="">随中岛桌方向</option>
            {layout?.direction === 'parallel' && <option value="parallel">平行入口方向</option>}
            {layout?.direction === 'perpendicular' && (
              <option value="perpendicular">垂直入口方向</option>
            )}
            <option value="manual">自定义角度</option>
          </HardscapeSelectField>
          {direction === 'manual' && (
            <HardscapeNumberField
              label="天花角度"
              unit="°"
              value={layout?.angle ?? 0}
              step={1}
              onCommit={(value) => {
                const degrees = Number(value)
                const angle = ((degrees % 180) + 180) % 180
                updateLayout({ angle: (Math.round(angle * 10) / 10) % 180 })
              }}
            />
          )}
          {kind === 'film' && (
            <HardscapeNumberField
              label="分块数量"
              unit="份"
              value={layout?.filmPanelCount ?? null}
              placeholder="自动"
              min={1}
              max={100}
              step={1}
              allowEmpty
              onCommit={(value) => {
                const count = value ? Number(value) : undefined
                if (count !== undefined && !Number.isInteger(count)) return
                updateLayout({ filmPanelCount: count })
              }}
            />
          )}
        </>
      )}
    </HardscapeSection>
  )
}
