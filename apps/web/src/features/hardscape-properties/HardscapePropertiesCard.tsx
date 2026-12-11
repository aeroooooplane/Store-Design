import { useId } from 'react'
import type { ReactNode, ComponentProps, SelectHTMLAttributes } from 'react'
import { Save, Undo2, X } from 'lucide-react'
import { CommitInput } from '../../components/CommitInput.tsx'
import './hardscape-properties.css'

/** Presentation only: the workbench owns selection, draft validation and history. */
export interface HardscapePropertiesCardProps {
  kind: 'ceiling' | 'facade'
  objectName?: string
  children: ReactNode
  dirty: boolean
  busy?: boolean
  disabled?: boolean
  canUndo: boolean
  error?: ReactNode
  status?: ReactNode
  onSave?: () => void
  autoSave?: {
    onCreate?: (() => void) | undefined
    onRetry?: (() => void) | undefined
  }
  onUndo: () => void
  onDeselect: () => void
}

export function HardscapePropertiesCard({
  kind,
  objectName,
  children,
  dirty,
  busy = false,
  disabled = false,
  canUndo,
  error,
  status,
  onSave,
  autoSave,
  onUndo,
  onDeselect,
}: HardscapePropertiesCardProps) {
  const id = useId()
  const title = kind === 'ceiling' ? '天花' : '门头'
  return (
    <section className="wb-card hardscape-card" aria-labelledby={id} aria-busy={busy}>
      <header className="hardscape-head">
        <h3 id={id}>
          {title}
          {objectName && <span> · {objectName}</span>}
        </h3>
        <button
          type="button"
          className="icon-button"
          aria-label={`取消选中${title}`}
          title="取消选中"
          disabled={busy || (!!autoSave && dirty)}
          onClick={onDeselect}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <fieldset
        className="hardscape-content"
        aria-label={`${title}参数`}
        disabled={disabled || (busy && !autoSave)}
      >
        {children}
      </fieldset>
      {error && (
        <div className="hardscape-error" role="alert">
          {error}
        </div>
      )}
      <footer className="hardscape-actions">
        <span className="hardscape-status" role="status">
          {status ?? (busy ? '保存中' : dirty ? '未保存' : '已保存')}
        </span>
        <button
          type="button"
          className="icon-button"
          title="撤销修改"
          aria-label={`撤销${title}修改`}
          disabled={disabled || (busy && !autoSave) || !canUndo}
          onClick={onUndo}
        >
          <Undo2 size={16} aria-hidden="true" />
        </button>
        {autoSave ? (
          autoSave.onRetry ? (
            <button type="button" disabled={disabled || busy} onClick={autoSave.onRetry}>
              重试保存
            </button>
          ) : (
            autoSave.onCreate && (
              <button type="button" className="primary" onClick={autoSave.onCreate}>
                创建门头
              </button>
            )
          )
        ) : (
          <button
            type="button"
            className="primary with-icon"
            disabled={disabled || busy || !dirty}
            onClick={onSave}
          >
            <Save size={16} aria-hidden="true" />
            保存
          </button>
        )}
      </footer>
    </section>
  )
}

export function HardscapeSection({
  title,
  help,
  children,
}: {
  title: string
  help?: string
  children: ReactNode
}) {
  return (
    <section className="hardscape-section" aria-label={title}>
      <h4 title={help}>{title}</h4>
      <div className="hardscape-fields">{children}</div>
    </section>
  )
}

export function HardscapeNumberField({
  label,
  unit = 'mm',
  action,
  ...input
}: Omit<ComponentProps<typeof CommitInput>, 'id' | 'aria-label'> & {
  label: string
  unit?: string
  action?: ReactNode
}) {
  const id = useId()
  return (
    <div className={`hardscape-field${action ? ' has-action' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <span className="hardscape-number">
        <CommitInput
          {...input}
          step={unit === 'mm' ? 10 : unit === 'm' ? 0.01 : (input.step ?? 1)}
          id={id}
          aria-label={label}
          aria-describedby={[input['aria-describedby'], id + '-unit'].filter(Boolean).join(' ')}
        />
        <span id={id + '-unit'}>{unit}</span>
      </span>
      {action}
    </div>
  )
}

export function HardscapeSelectField({
  label,
  children,
  ...select
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId()
  return (
    <div className="hardscape-field">
      <label htmlFor={id}>{label}</label>
      <select {...select} id={id}>
        {children}
      </select>
    </div>
  )
}
