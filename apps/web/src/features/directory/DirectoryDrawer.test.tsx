import { StrictMode, useState } from 'react'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DirectoryDrawer } from './DirectoryDrawer.tsx'
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)
it('StrictMode下聚焦名称、处理中不关闭、关闭后回到新建按钮', async () => {
  function Harness() {
    const [open, setOpen] = useState(false),
      [busy, setBusy] = useState(true)
    return (
      <>
        <button onClick={() => setOpen(true)}>新建</button>
        {open && (
          <DirectoryDrawer title="新建" busy={busy} onClose={() => setOpen(false)}>
            <label>
              名称
              <input />
            </label>
            <button onClick={() => setBusy(false)}>请求完成</button>
          </DirectoryDrawer>
        )}
      </>
    )
  }
  render(
    <StrictMode>
      <Harness />
    </StrictMode>,
  )
  const trigger = screen.getByRole('button', { name: '新建' })
  trigger.focus()
  fireEvent.click(trigger)
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('名称')))
  const dialog = screen.getByRole('dialog')
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '关闭新建' }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '请求完成' }))
  fireEvent.click(screen.getByRole('button', { name: '关闭新建' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(document.activeElement).toBe(trigger))
})
