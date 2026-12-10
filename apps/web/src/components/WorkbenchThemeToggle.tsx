import { useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { Moon, Sun } from 'lucide-react'
import { matchPath, useLocation } from 'react-router'
import { startWorkbenchThemeRipple } from './workbench-theme-ripple.ts'

import '../styles/workbench-theme.css'

// Retain the original storage key so existing theme choices carry over.
const STORAGE_KEY = 'store-design.directory-theme'
const THEMED_ROUTES = [
  '/',
  '/display',
  '/display/:taskId',
  '/settings',
  '/projects/:projectId',
  '/projects/:projectId/design',
]

function setWorkbenchDark(dark: boolean) {
  document.documentElement.toggleAttribute('data-workbench-dark', dark)
}

function setWorkbenchFavicon(dark: boolean) {
  const favicon = document.querySelector<HTMLLinkElement>('#workbench-favicon')
  if (favicon) {
    const filename = dark ? 'favicon-dark.svg' : 'favicon.svg'
    favicon.href = new URL(filename, favicon.href).href
  }
}

export function WorkbenchThemeToggle() {
  const { pathname } = useLocation()
  const themed = THEMED_ROUTES.some((path) => matchPath(path, pathname))
  const [dark, setDark] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === 'dark'
    } catch {
      return false
    }
  })
  const requestedDark = useRef(dark)
  const ripple = useRef<ReturnType<typeof startWorkbenchThemeRipple>>(undefined)

  useLayoutEffect(() => {
    const active = themed && requestedDark.current
    setWorkbenchDark(active)
    setWorkbenchFavicon(active)
    return () => {
      ripple.current?.cancel()
      ripple.current = undefined
      setWorkbenchDark(false)
    }
  }, [pathname, themed])

  if (!themed) return null

  function toggleTheme(event: MouseEvent<HTMLButtonElement>) {
    const next = !requestedDark.current
    requestedDark.current = next
    setDark(next)
    setWorkbenchFavicon(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? 'dark' : 'light')
    } catch {
      // The toggle still works within this tab when storage is unavailable.
    }

    if (ripple.current) {
      ripple.current.pulse()
      return
    }
    ripple.current = startWorkbenchThemeRipple(
      event.currentTarget,
      () => setWorkbenchDark(next),
      () => {
        ripple.current = undefined
        setWorkbenchDark(requestedDark.current)
      },
    )
    if (!ripple.current) setWorkbenchDark(next)
  }

  return (
    <button
      type="button"
      className="workbench-theme-toggle"
      aria-label="暗夜模式"
      aria-pressed={dark}
      title={dark ? '切换到浅色模式' : '切换到暗夜模式'}
      onClick={toggleTheme}
    >
      <Moon className="workbench-theme-icon-light" size={17} aria-hidden="true" />
      <Sun className="workbench-theme-icon-dark" size={17} aria-hidden="true" />
    </button>
  )
}
