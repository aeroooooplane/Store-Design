import type { DisplayRulesView } from '@store/shared'

export function DisplayVersionSelect({
  view,
  value = view.version,
  onChange,
  disabled,
}: {
  view: DisplayRulesView
  value?: string
  onChange: (version: string) => void
  disabled?: boolean
}) {
  return (
    <label>
      <span>展陈版本</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {(view.versions ?? [view.version]).map((version) => (
          <option key={version}>{version}</option>
        ))}
      </select>
    </label>
  )
}
