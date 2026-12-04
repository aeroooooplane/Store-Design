import { useReducer } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { LayoutSchema, rectangleSpace, wallArtAsset, wallArtSize } from '@store/shared'
import { catalogItem, editorReducer, initialEditorState } from '../editor-state.ts'
import { PropertiesPanel } from '../plan-editor/PropertiesPanel.tsx'

const upload = vi.hoisted(() => vi.fn())
vi.mock('../model-artwork/api.ts', () => ({ uploadArtwork: upload }))
vi.mock('../model-artwork/prepare-image.ts', () => ({
  ARTWORK_ACCEPT: '.png',
  prepareArtworkFile: async () => new Blob(['image'], { type: 'image/webp' }),
}))
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
const space = rectangleSpace(8, 6, 3.2)
const asset = wallArtAsset()
function Harness({
  locked = false,
  elevation = 1.42,
  width = 1.7,
  height = 0.98,
}: {
  locked?: boolean
  elevation?: number
  width?: number
  height?: number
}) {
  const item = {
    ...catalogItem(
      LayoutSchema.parse({ schemaVersion: 3, items: [], planning: null }),
      asset,
      2,
      0,
    ),
    mount: 'wall' as const,
    elevation,
    w: width,
    h: height,
    locked,
  }
  const [state, dispatch] = useReducer(
    editorReducer,
    initialEditorState(LayoutSchema.parse({ schemaVersion: 3, items: [item], planning: null })),
  )
  const selected = state.layout.items[0]!
  return (
    <>
      <PropertiesPanel
        selected={selected}
        layout={state.layout}
        projectId="project"
        market="domestic"
        space={space}
        assetMap={new Map([[asset.id, asset]])}
        dispatch={dispatch}
        onRotate={(by) =>
          dispatch({ type: 'turn', id: selected.id, rotation: selected.rotation + by })
        }
      />
      <output aria-label="灯箱状态">
        {JSON.stringify({
          ...wallArtSize(selected),
          artwork: selected.artwork,
          rotation: selected.rotation,
          elevation: selected.elevation,
          cx: selected.cx,
          cz: selected.cz,
          product: selected.lightboxProduct,
        })}
      </output>
      <button onClick={() => dispatch({ type: 'undo' })}>撤回测试</button>
    </>
  )
}
const state = () =>
  JSON.parse(screen.getByLabelText('灯箱状态').textContent) as {
    w: number
    h: number
    d: number
    rotation: number
    elevation: number
    cx: number
    cz: number
    artwork?: { name: string } | null
    product?: string
  }
it('三个常规尺寸支持横竖方向、独立撤回，关闭面板不改尺寸', () => {
  render(<Harness />)
  const open = () => fireEvent.click(screen.getByRole('button', { name: '常规尺寸' }))
  open()
  const choices = screen.getByRole('group', { name: '常规尺寸' })
  expect(within(choices).getAllByRole('button')).toHaveLength(4)
  fireEvent.click(within(choices).getByRole('button', { name: '1200 × 800 mm' }))
  expect(state()).toMatchObject({ w: 1.2, h: 0.8 })
  expect(screen.queryByRole('group', { name: '常规尺寸' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '撤回测试' }))
  expect(state()).toMatchObject({ w: 1.7, h: 0.98 })
  fireEvent.click(screen.getByRole('button', { name: '竖版' }))
  open()
  fireEvent.click(screen.getByRole('button', { name: '1000 × 2000 mm' }))
  expect(state()).toMatchObject({ w: 1, h: 2 })
  open()
  fireEvent.keyDown(screen.getByRole('group', { name: '常规尺寸' }), { key: 'Escape' })
  expect(screen.queryByRole('group', { name: '常规尺寸' })).toBeNull()
  expect(state()).toMatchObject({ w: 1, h: 2 })
})
it('比例锁按画片宽高工作，90度旋转后不把厚度当宽度，非法值不修改', () => {
  render(<Harness />)
  fireEvent.click(screen.getByRole('button', { name: '顺时针旋转 90°' }))
  expect(state().rotation).toBe(90)
  expect(screen.getByRole('button', { name: '比例已锁' }).getAttribute('aria-pressed')).toBe('true')
  const width = screen.getByRole('spinbutton', { name: '画面宽度（mm）' })
  fireEvent.change(width, { target: { value: '3400' } })
  expect(state().w).toBe(1.7)
  fireEvent.blur(width)
  expect(state()).toMatchObject({ w: 3.4, h: 1.96, d: 0.08, rotation: 90 })
  fireEvent.change(width, { target: { value: '-10' } })
  fireEvent.blur(width)
  expect(state().w).toBe(3.4)
  expect(screen.getByRole('alert').textContent).toContain('1–50000')
})
it('卡片不展示效果图，点击自定义才出现上传，上传及恢复产品保留原链路', async () => {
  const view = render(<Harness />)
  expect(screen.queryByRole('img')).toBeNull()
  expect(screen.queryByLabelText('画面上传区，可粘贴图片或拖入文件')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '自定义' }))
  const dialog = screen.getByRole('dialog', { name: '自定义灯箱画面' })
  upload.mockResolvedValue({
    fileId: '00000000-0000-4000-8000-000000000001',
    name: '画面',
    width: 800,
    height: 1200,
    fit: 'contain',
  })
  fireEvent.change(view.container.querySelector('input[type=file]')!, {
    target: { files: [new File(['x'], '灯箱.png', { type: 'image/png' })] },
  })
  await waitFor(() => expect(state().artwork?.name).toBe('画面'))
  expect(state()).toMatchObject({ w: 0.98, h: 1.47, elevation: 0.93 })
  fireEvent.click(within(dialog).getByRole('button', { name: '关闭窗口' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('img')).toBeNull()
  expect(screen.getByLabelText<HTMLSelectElement>('灯箱产品').value).toBe('custom')
  fireEvent.change(screen.getByLabelText('灯箱产品'), { target: { value: 'luna' } })
  expect(state().artwork).toBeNull()
  expect(state().product).toBe('luna')
})
it('锁定灯箱时禁用尺寸、产品、上传和旋转操作', () => {
  render(<Harness locked />)
  for (const name of ['常规尺寸', '比例已锁', '自定义', '顺时针旋转 90°'])
    expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true)
  expect(
    screen.getByRole<HTMLInputElement>('spinbutton', { name: '画面宽度（mm）' }).disabled,
  ).toBe(true)
})

it('上传过程中不能关闭窗口，成功或失败后恢复关闭', async () => {
  render(<Harness />)
  fireEvent.click(screen.getByRole('button', { name: '自定义' }))
  let resolveUpload!: (value: unknown) => void
  upload.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveUpload = resolve
      }),
  )
  const dialog = screen.getByRole('dialog')
  fireEvent.drop(within(dialog).getByLabelText('画面上传区，可粘贴图片或拖入文件'), {
    dataTransfer: { files: [new File(['x'], '慢速.png')] },
  })
  await waitFor(() => expect(upload).toHaveBeenCalled())
  const close = within(dialog).getByRole<HTMLButtonElement>('button', { name: '关闭窗口' })
  expect(close.disabled).toBe(true)
  fireEvent.click(close)
  fireEvent.click(dialog)
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false)
  expect(screen.getByRole('dialog')).toBe(dialog)
  resolveUpload({
    fileId: '00000000-0000-4000-8000-000000000002',
    name: '慢速画面',
    width: 800,
    height: 1200,
    fit: 'contain',
  })
  await waitFor(() => expect(state().artwork?.name).toBe('慢速画面'))
  expect(close.disabled).toBe(false)
  upload.mockRejectedValue(new Error('网络中断'))
  fireEvent.drop(within(dialog).getByLabelText('画面上传区，可粘贴图片或拖入文件'), {
    dataTransfer: { files: [new File(['x'], '失败.png')] },
  })
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(close.disabled).toBe(false)
  fireEvent.click(close)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('宽高、比例锁、常规尺寸和方向均固定非默认上边沿中点；穿地时拒绝', () => {
  render(<Harness elevation={1.15} />)
  const top = () => Number((state().elevation + state().h).toFixed(3))
  const size = (name: string, value: string) => {
    const input = screen.getByRole('spinbutton', { name })
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
  }
  fireEvent.click(screen.getByRole('button', { name: '比例已锁' }))
  size('画面高度（mm）', '800')
  expect(state()).toMatchObject({ h: 0.8, elevation: 1.33, cx: 2, cz: 0 })
  size('画面宽度（mm）', '1400')
  expect(top()).toBe(2.13)
  fireEvent.click(screen.getByRole('button', { name: '锁定比例' }))
  size('画面宽度（mm）', '1750')
  expect(state()).toMatchObject({ w: 1.75, h: 1, elevation: 1.13 })
  fireEvent.click(screen.getByRole('button', { name: '常规尺寸' }))
  fireEvent.click(screen.getByRole('button', { name: '2000 × 1000 mm' }))
  expect(top()).toBe(2.13)
  fireEvent.click(screen.getByRole('button', { name: '竖版' }))
  expect(state()).toMatchObject({ w: 1, h: 2, elevation: 0.13, cx: 2, cz: 0 })
  fireEvent.click(screen.getByRole('button', { name: '撤回测试' }))
  expect(state()).toMatchObject({ w: 2, h: 1, elevation: 1.13 })
  size('画面高度（mm）', '2500')
  expect(screen.getByRole('alert').textContent).toContain('上边沿中点固定')
  expect(state()).toMatchObject({ w: 2, h: 1, elevation: 1.13 })
})

it.each([
  [0.564, false],
  [0.563, true],
] as const)('离地%s米时方向与预设按毫米判断恰好触地/超出1mm', (elevation, blocked) => {
  const first = render(<Harness elevation={elevation} height={1.136} />)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '竖版' }).disabled).toBe(blocked)
  if (!blocked) {
    fireEvent.click(screen.getByRole('button', { name: '竖版' }))
    expect(state()).toMatchObject({ w: 1.136, h: 1.7, elevation: 0 })
  }
  first.unmount()
  render(<Harness elevation={elevation} height={1.136} width={0.7} />)
  fireEvent.click(screen.getByRole('button', { name: '常规尺寸' }))
  const preset = screen.getByRole<HTMLButtonElement>('button', { name: '980 × 1700 mm' })
  expect(preset.disabled).toBe(blocked)
  if (!blocked) {
    fireEvent.click(preset)
    expect(state()).toMatchObject({ w: 0.98, h: 1.7, elevation: 0 })
  }
})
