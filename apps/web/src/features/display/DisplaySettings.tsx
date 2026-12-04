import type { DisplayEdits, DisplayRulesView } from '@store/shared'
import type { ReactNode } from 'react'
import { CircleHelp } from 'lucide-react'
import { DisplayVersionSelect } from './DisplayVersionSelect.tsx'

export function DisplaySettings({
  view,
  edits,
  onChange,
  onVersion,
  disabled,
  children,
}: {
  view: DisplayRulesView
  edits: DisplayEdits
  onChange: (edits: DisplayEdits) => void
  onVersion: (version: string) => void
  disabled?: boolean
  children?: ReactNode
}) {
  return (
    <section className="wb-card display-settings" aria-label="展陈信息">
      <header>
        <h3>展陈信息</h3>
        <button
          type="button"
          className="icon-button"
          aria-label="展陈信息说明"
          title="方向与端头统一同步全部桌子；选中不同桌子不会更改这些设置。"
        >
          <CircleHelp size={16} />
        </button>
      </header>
      {children}
      <DisplayVersionSelect
        view={view}
        value={edits.ruleVersion ?? view.version}
        onChange={onVersion}
        disabled={disabled}
      />
      <div className="display-setting-row">
        <span>陈列方向</span>
        <div className="tabs" role="group" aria-label="统一陈列方向">
          {(
            [
              [null, '自动'],
              ['landscape', '横版'],
              ['portrait', '竖版'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={label}
              type="button"
              disabled={disabled}
              aria-pressed={edits.orientation === value}
              onClick={() => onChange({ ...edits, orientation: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {edits.orientation !== 'portrait' && (
        <div className="display-setting-row">
          <span>端头位置</span>
          <div className="tabs" role="group" aria-label="统一横版端头">
            {(['left', 'right'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={edits.landscapeEnd === value}
                disabled={disabled}
                onClick={() => onChange({ ...edits, landscapeEnd: value })}
              >
                {value === 'left' ? '左侧' : '右侧'}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
