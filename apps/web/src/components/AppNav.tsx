import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Boxes, FolderKanban, Settings } from 'lucide-react'
import { NavLink, Outlet, useMatch } from 'react-router'

import { isProjectPilot } from '../api/deployment.ts'
import { WorkbenchThemeToggle } from './WorkbenchThemeToggle.tsx'

const LINKS = [
  { to: '/display', label: '展陈', icon: Boxes },
  { to: '/settings', label: '设置', icon: Settings },
]

const ProjectNavContext = createContext<{
  info: HTMLDivElement | null
} | null>(null)

export function ProjectNavSlot({ slot, children }: { slot: 'info'; children: ReactNode }) {
  const nav = useContext(ProjectNavContext)
  if (!nav) return children
  const host = nav[slot]
  return host ? createPortal(children, host) : null
}

/** Top bar shared by every page: brand mark and the three top-level sections. */
export function AppLayout() {
  const project = useMatch('/projects/:projectId')
  const [info, setInfo] = useState<HTMLDivElement | null>(null)
  return (
    <ProjectNavContext.Provider value={{ info }}>
      <nav className={project ? 'app-nav app-nav-project' : 'app-nav'} aria-label="主导航">
        {/* The name stays readable when narrow screens hide the text next to the logo. */}
        <NavLink to="/" className="app-brand" end aria-label="门店空间设计工作台">
          <img
            className="app-logo app-logo-light"
            src={`${import.meta.env.BASE_URL}favicon.svg`}
            alt=""
            width={28}
            height={28}
          />
          <img
            className="app-logo app-logo-dark"
            src={`${import.meta.env.BASE_URL}favicon-dark.svg`}
            alt=""
            width={28}
            height={28}
          />
          <span className="app-brand-name">门店空间设计工作台</span>
        </NavLink>
        <div className="app-nav-links">
          <NavLink
            to="/"
            end
            className={project ? 'app-nav-link active' : 'app-nav-link'}
            aria-label="项目"
          >
            <FolderKanban size={15} aria-hidden="true" />
            <span className="app-nav-label">项目</span>
          </NavLink>
          {!isProjectPilot &&
            LINKS.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} aria-label={label} className="app-nav-link">
                <Icon size={15} aria-hidden="true" />
                <span className="app-nav-label">{label}</span>
              </NavLink>
            ))}
        </div>
        {project && <div className="app-project-info" ref={setInfo} />}
        <WorkbenchThemeToggle />
      </nav>
      <Outlet />
    </ProjectNavContext.Provider>
  )
}
