import { createContext, useContext, useState, useEffect } from 'react'
import type { ReactNode } from 'react'

const key = 'store-design.wall-seams'
function initial() {
  try {
    return localStorage.getItem(key) !== 'off'
  } catch {
    return true
  }
}
const visibility = createContext({
  enabled: true,
  toggle: () => {},
  report: (_message: string) => {},
})
const warning = createContext('')
export function WallSeamScope({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(initial)
  const [message, report] = useState('')
  useEffect(() => {
    try {
      localStorage.setItem(key, enabled ? 'on' : 'off')
    } catch {
      /* In-memory preference only. */
    }
  }, [enabled])
  return (
    <visibility.Provider value={{ enabled, toggle: () => setEnabled((v) => !v), report }}>
      <warning.Provider value={enabled ? message : ''}>{children}</warning.Provider>
    </visibility.Provider>
  )
}
export function useWallSeams() {
  return useContext(visibility)
}
export function WallSeamToggle() {
  const { enabled, toggle } = useWallSeams()
  return (
    <section className="space-info-card">
      <div className="space-info-heading">
        <h3>墙面分缝</h3>
        <button
          type="button"
          role="switch"
          aria-label="墙面分缝"
          aria-checked={enabled}
          aria-pressed={enabled}
          className="fixture-draw-button"
          onClick={toggle}
        >
          {enabled ? '已开启' : '已关闭'}
        </button>
      </div>
    </section>
  )
}
export function WallSeamWarning() {
  const text = useContext(warning)
  return text ? <li className="warning">{text}</li> : null
}
