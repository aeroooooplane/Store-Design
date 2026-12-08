import { useLayoutEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { useMatch } from 'react-router'

import './directory-theme.css'

const STORAGE_KEY = 'store-design.directory-theme'

export function DirectoryThemeToggle() {
  const projects = useMatch('/')
  const displays = useMatch('/display')
  const isDirectory = projects !== null || displays !== null
  const [dark, setDark] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === 'dark'
    } catch {
      return false
    }
  })

  useLayoutEffect(() => {
    const root = document.documentElement
    root.toggleAttribute('data-directory-dark', isDirectory && dark)
    return () => root.removeAttribute('data-directory-dark')
  }, [dark, isDirectory])

  if (!isDirectory) return null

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
      className="directory-theme-toggle"
      aria-label="暗夜模式"
      aria-pressed={dark}
      title={dark ? '切换到浅色模式' : '切换到暗夜模式'}
      onClick={toggleTheme}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  )
}
