import { DISPLAY_PPT_VIEWS } from '@store/shared'
import type { DisplayPptViews } from '@store/shared'

/** Which pages each table gets in the PPT: 3D, the slot diagram, or both. */
export function PptViewsSelect({
  value,
  onChange,
  disabled,
}: {
  value: DisplayPptViews
  onChange: (value: DisplayPptViews) => void
  disabled?: boolean
}) {
  return (
    <label className="ppt-views">
      <span>导出</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as DisplayPptViews)}
      >
        {DISPLAY_PPT_VIEWS.map((v) => (
          <option key={v} value={v}>
            {{ plan: '平面', '3d': '三维', both: '平面+三维' }[v]}
          </option>
        ))}
      </select>
    </label>
  )
}
