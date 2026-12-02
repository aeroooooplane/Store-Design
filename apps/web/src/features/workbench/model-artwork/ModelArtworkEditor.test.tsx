import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { LayoutItem } from '@store/shared'
import { ModelArtworkEditor } from './ModelArtworkEditor.tsx'

const mocks = vi.hoisted(() => ({ upload: vi.fn(), prepare: vi.fn() }))
vi.mock('./api.ts', () => ({ uploadArtwork: mocks.upload }))
vi.mock('./prepare-image.ts', () => ({
  ARTWORK_ACCEPT: '.png,.pdf',
  prepareArtworkFile: mocks.prepare,
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
const item: LayoutItem = {
  id: 'screen-1',
  assetId: 'asset-2587726',
  name: '电子水牌',
  function: 'screen',
  cx: 1,
  cz: 1,
  rotation: 0,
  w: 0.55,
  d: 0.35,
  h: 1.65,
  locked: false,
  placeholder: false,
}
const image = {
  fileId: '00000000-0000-4000-8000-000000000001',
  name: '画面',
  width: 800,
  height: 1200,
  fit: 'contain' as const,
}
it.each(['drop', 'paste', 'file'])(
  '%s上传后只提交当前道具的画面，输入可再次选择同文件',
  async (way) => {
    mocks.prepare.mockResolvedValue(new Blob(['webp'], { type: 'image/webp' }))
    mocks.upload.mockResolvedValue(image)
    const dispatch = vi.fn()
    const view = render(<ModelArtworkEditor item={item} projectId="p" dispatch={dispatch} />)
    const file = new File(['png'], '画面.png', { type: 'image/png' })
    const area = screen.getByLabelText('画面上传区，可粘贴图片或拖入文件')
    if (way === 'drop') fireEvent.drop(area, { dataTransfer: { files: [file] } })
    else if (way === 'paste') fireEvent.paste(area, { clipboardData: { files: [file] } })
    else fireEvent.change(view.container.querySelector('input')!, { target: { files: [file] } })
    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({ type: 'setArtwork', id: item.id, artwork: image }),
    )
    expect(mocks.upload).toHaveBeenCalledWith('p', '画面.png', expect.any(Blob))
  },
)
it('切换选择时未完成的上传不会套用到新模型，失败有提示', async () => {
  let finish!: (value: Blob) => void
  mocks.prepare.mockImplementation(
    () =>
      new Promise<Blob>((resolve) => {
        finish = resolve
      }),
  )
  const dispatch = vi.fn()
  const view = render(<ModelArtworkEditor item={item} projectId="p" dispatch={dispatch} />)
  fireEvent.drop(screen.getByLabelText('画面上传区，可粘贴图片或拖入文件'), {
    dataTransfer: { files: [new File(['x'], 'a.png')] },
  })
  view.unmount()
  await act(async () => {
    finish(new Blob())
    await Promise.resolve()
  })
  expect(mocks.upload).not.toHaveBeenCalled()
  expect(dispatch).not.toHaveBeenCalled()
  mocks.prepare.mockRejectedValue(new Error('无法读取文件'))
  render(<ModelArtworkEditor item={item} projectId="p" dispatch={dispatch} />)
  fireEvent.drop(screen.getByLabelText('画面上传区，可粘贴图片或拖入文件'), {
    dataTransfer: { files: [new File(['x'], 'a.png')] },
  })
  expect((await screen.findByRole('alert')).textContent).toContain('无法读取文件')
})
