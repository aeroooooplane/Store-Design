import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { renderWithClient } from '../test-utils/render.tsx'
import { AppLayout, ProjectNavSlot } from './AppNav.tsx'

afterEach(cleanup)

it('opens the project directory directly from the workbench and keeps project information in the top bar', async () => {
  renderWithClient(
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<h1>项目目录</h1>} />
        <Route
          path="/projects/:projectId"
          element={
            <main>
              <ProjectNavSlot slot="info">
                <span>测试门店 · 国内 · 48 m²</span>
              </ProjectNavSlot>
              <p>工作区域</p>
            </main>
          }
        />
      </Route>
    </Routes>,
    { router: { initialEntries: ['/projects/example'] } },
  )
  const info = await screen.findByText('测试门店 · 国内 · 48 m²')
  const nav = screen.getByRole('navigation', { name: '主导航' })
  expect(nav.contains(info)).toBe(true)
  expect(screen.getByRole('main').contains(info)).toBe(false)
  expect(
    within(nav).getByRole('link', { name: '设置' }).compareDocumentPosition(info) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  const entry = within(nav).getByRole('link', { name: '项目' })
  expect(entry.getAttribute('href')).toBe('/')
  expect(entry.classList.contains('active')).toBe(true)
  expect(within(nav).queryByText('导出项目')).toBeNull()
  fireEvent.click(entry)
  expect(await screen.findByRole('heading', { name: '项目目录' })).toBeTruthy()
  expect(screen.queryByText('工作区域')).toBeNull()
  expect(within(nav).getByRole('link', { name: '项目' }).getAttribute('aria-current')).toBe('page')
})
