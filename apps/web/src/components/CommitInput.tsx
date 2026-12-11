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
          if (next && (input.validity.rangeUnderflow || input.validity.rangeOverflow)) return
          if (next && (!Number.isFinite(input.valueAsNumber) || input.valueAsNumber === value))
            return
        }
        onCommit(next)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (type === 'number' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
          // Prevent native step alignment and keep canvas shortcuts out of this draft.
          event.preventDefault()
          event.stopPropagation()
          const input = event.currentTarget
          if (input.disabled || input.readOnly || input.validity.badInput) return
          const step = Number(props.step ?? 1)
          const amount = Number.isFinite(step) && step > 0 ? step : 1
          const current = input.value === '' ? 0 : input.valueAsNumber
          if (!Number.isFinite(current)) return
          const min = props.min === undefined ? -Infinity : Number(props.min)
          const max = props.max === undefined ? Infinity : Number(props.max)
          const next = Math.min(
            max,
            Math.max(min, current + (event.key === 'ArrowUp' ? amount : -amount)),
          )
          if (Number.isFinite(next)) setDraft(String(Number(next.toFixed(10))))
          return
        }
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        event.stopPropagation()
        event.preventDefault()
        cancel.current = event.key === 'Escape'
        event.currentTarget.blur()
      }}
    />
  )
}
