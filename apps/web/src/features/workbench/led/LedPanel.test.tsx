import { useReducer } from 'react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  LayoutSchema,
  rectangleSpace,
  ledFaces,
  makeLed,
  ledWidth,
  ledMatches,
} from '@store/shared'
import type { LayoutItem } from '@store/shared'
import { editorReducer, initialEditorState } from '../editor-state.ts'
import { LedPanel } from './LedPanel.tsx'

const space = rectangleSpace(6, 4, 3.2)
const faces = ledFaces(space, [])
const wall = faces[0]!
const sample = makeLed(wall, 'led', {
  horizontal: true,
  columns: 6,
  rows: 6,
  bottom: 0.61,
  offset: 1,
})!
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
function setup(item = sample, others: LayoutItem[] = []) {
  const original = LayoutSchema.parse({ schemaVersion: 3, items: [item, ...others] })
  let current = item
  function Panel() {
    const [state, dispatch] = useReducer(editorReducer, initialEditorState(original))
    current = state.layout.items[0]!
    return (
      <>
        <LedPanel
          item={current}
          dispatch={dispatch}
          layout={state.layout}
          space={space}
          shopType="side_hall"
          projectId="sample"
        />
        <button onClick={() => dispatch({ type: 'undo' })}>撤销</button>
      </>
    )
  }
  render(<Panel />)
  return () => current
}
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
  vi.restoreAllMocks()
})

it('只按左右净空居中，保留离地高度、尺寸和行列，能一步撤销', () => {
  const current = setup(sample, [
    makeLed(wall, 'other', { horizontal: true, columns: 2, offset: 0, bottom: 0.61 })!,
  ])
  expect(button('居中').getAttribute('data-led-tip')).toContain('左右净空')
  click('居中')
  expect(current().led?.offset).toBeCloseTo((wall.length + 0.64 - 1.92) / 2)
  expect(current().elevation).toBe(0.61)
  expect(current().led).toMatchObject({ columns: 6, rows: 6, horizontal: true })
  expect(ledMatches(current(), faces)).toBe(true)
  click('居中')
  click('撤销')
  expect(current().led?.offset).toBeCloseTo(1)
})
it('转角按整列平衡外侧留白，不抬高或裁短', () => {
  const corner = faces.find((f) => f.corner)!
  const folded = makeLed(corner, 'led', {
    horizontal: true,
    columns: 12,
    rows: 5,
    left: 3,
    bottom: 0.37,
  })!
  const current = setup(folded)
  click('居中')
  const led = current().led!
  expect(led.columns).toBe(12)
  expect(Math.abs(2 * led.offset + ledWidth(led) - corner.length)).toBeLessThanOrEqual(0.321)
  expect(current().elevation).toBe(0.37)
  expect(ledMatches(current(), faces)).toBe(true)
})
it('单独调整两端时对端不移动，屏高按整行，切换方向和分块同步', () => {
  const current = setup()
  expect(screen.queryByText(/沿墙拖动/)).toBeNull()
  expect(screen.getByLabelText('LED 模组分块').children.length).toBe(10)
  click('增加左端')
  expect(current().led?.offset).toBeCloseTo(0.68)
  expect(current().led?.columns).toBe(7)
  click('增加右端')
  expect(current().led?.offset).toBeCloseTo(0.68)
  expect(current().led?.columns).toBe(8)
  click('减少左端')
  click('减少右端')
  expect(current().led?.offset).toBeCloseTo(1)
  click('增加屏高')
  expect(current().h).toBeCloseTo(1.12)
  click('减少屏高')
  click('竖铺')
  expect(current().led).toMatchObject({ horizontal: false, rows: 3, columns: 12 })
  expect(screen.getByLabelText('LED 模组分块').children.length).toBe(13)
  click('显示分块')
  expect(screen.queryByLabelText('LED 模组分块')).toBeNull()
})
it('离地高度键盘步进 10 毫米，取消不提交，输入后再居中不改变高度', () => {
  const current = setup()
  const el = screen.getByRole<HTMLInputElement>('spinbutton', { name: '离地高度' })
  el.focus()
  fireEvent.keyDown(el, { key: 'ArrowUp' })
  expect(el.value).toBe('620')
  expect(current().elevation).toBe(0.61)
  fireEvent.keyDown(el, { key: 'Escape' })
  expect(el.value).toBe('610')
  el.focus()
  fireEvent.change(el, { target: { value: '730' } })
  fireEvent.keyDown(el, { key: 'Enter' })
  click('居中')
  expect(current().elevation).toBe(0.73)
})
it('画面适配、素材弹窗和安装框选按需出现', () => {
  const current = setup()
  click('完整画面')
  expect(current().led?.fit).toBe('contain')
  expect(document.querySelector('video')?.style.objectFit).toBe('contain')
  expect(screen.queryByRole('dialog')).toBeNull()
  click('自定义')
  expect(screen.getByRole('dialog', { name: '自定义 LED 画面' })).toBeTruthy()
  click('关闭窗口')
  expect(screen.queryByLabelText('拖框指定 LED 铺设区域')).toBeNull()
  click('安装位置与框选')
  expect(screen.getByLabelText('拖框指定 LED 铺设区域')).toBeTruthy()
  click('安装位置与框选')
  click('默认尺寸')
  expect(current().led?.fit).toBe('contain')
})
it('已锁定的屏幕不可删除、改尺寸或居中', () => {
  setup({ ...sample, locked: true })
  for (const name of ['删除 LED 屏', '居中', '增加左端', '增加屏高', '默认尺寸', '自定义'])
    expect(button(name).matches(':disabled')).toBe(true)
})
it('墙面已满时两端禁止继续加列，减一列只释放对应侧', () => {
  const current = setup(
    makeLed(wall, 'led', { columns: 18, horizontal: true, offset: 0.12, rows: 4, bottom: 0.7 })!,
  )
  for (const name of ['增加左端', '增加右端']) expect(button(name).matches(':disabled')).toBe(true)
  click('减少右端')
  expect(current().led?.offset).toBeCloseTo(0.12)
  expect(button('增加右端').matches(':disabled')).toBe(false)
  expect(button('增加左端').matches(':disabled')).toBe(true)
})
it('播放按钮与网格分开控制，适配切换保留画面位置', () => {
  const current = setup()
  const video = document.querySelector('video')!
  const play = vi.spyOn(video, 'play').mockResolvedValue(undefined)
  click('播放预览')
  expect(play).toHaveBeenCalledOnce()
  fireEvent.playing(video)
  expect(button('暂停预览')).toBeTruthy()
  click('完整画面')
  expect(current().led?.offset).toBeCloseTo(1)
  expect(current().elevation).toBe(0.61)
  expect(screen.getByLabelText('LED 模组分块')).toBeTruthy()
})
