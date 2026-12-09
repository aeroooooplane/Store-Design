import { useLayoutEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { matchPath, useLocation } from 'react-router'

import '../styles/workbench-theme.css'

// Retain the original storage key so existing theme choices carry over.
const STORAGE_KEY = 'store-design.directory-theme'
const THEMED_ROUTES = [
  '/',
  '/display',
  '/display/:taskId',
  '/projects/:projectId',
  '/projects/:projectId/design',
]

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

  useLayoutEffect(() => {
    const root = document.documentElement
    const darkActive = themed && dark
    root.toggleAttribute('data-workbench-dark', darkActive)

    const favicon = document.querySelector<HTMLLinkElement>('#workbench-favicon')
    if (favicon) {
      const filename = darkActive ? 'favicon-dark.svg' : 'favicon.svg'
      favicon.href = new URL(filename, favicon.href).href
    }

    return () => root.removeAttribute('data-workbench-dark')
  }, [dark, themed])

  if (!themed) return null

  function toggleTheme() {
    const next = !dark
    setDark(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? 'dark' : 'light')
    } catch {
      // The toggle still works within this tab when storage is unavailable.
    }
  }

  const Icon = dark ? Sun : Moon
  return (
    <button
      type="button"
      className="workbench-theme-toggle"
      aria-label="暗夜模式"
      aria-pressed={dark}
      title={dark ? '切换到浅色模式' : '切换到暗夜模式'}
      onClick={toggleTheme}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  )
}
