import { useEffect, useRef, useState } from 'react'
import type { ComponentPropsWithoutRef } from 'react'

type CommitInputProps = Omit<
  ComponentPropsWithoutRef<'input'>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'onKeyDown'
> & {
  type?: 'number' | 'text'
  value: string | number | null
  allowEmpty?: boolean
  onCommit: (value: string) => void
}

/** Keep typing local until the user leaves the field or presses Enter. */
export function CommitInput({
  type = 'number',
  value,
  allowEmpty = type === 'text',
  onCommit,
  ...props
}: CommitInputProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancel = useRef(false)
  const field = useRef<HTMLInputElement>(null)
  const editing = draft !== null

  useEffect(() => {
    const input = field.current
    if (!editing || !input) return
    const document = input.ownerDocument
    // The plan can switch selection on pointerdown, before the browser moves focus.
    const leaveField = (event: PointerEvent) => {
      if (event.target !== input && document.activeElement === input) input.blur()
    }
    document.addEventListener('pointerdown', leaveField, true)
    return () => document.removeEventListener('pointerdown', leaveField, true)
  }, [editing])

  return (
    <input
      {...props}
      ref={field}
      type={type}
      value={draft ?? value ?? ''}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={(event) => {
        const input = event.currentTarget
        const next = input.value
        const cancelled = cancel.current
        cancel.current = false
        setDraft(null)
        if (cancelled || draft === null || next === String(value ?? '')) return
        if (type === 'number') {
          if (input.validity.badInput || (!next && !allowEmpty)) return
          if (next && (!Number.isFinite(input.valueAsNumber) || input.valueAsNumber === value))
            return
        }
        onCommit(next)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape'))
          return
        event.preventDefault()
        cancel.current = event.key === 'Escape'
        event.currentTarget.blur()
      }}
    />
  )
}
