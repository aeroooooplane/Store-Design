import { expect, it } from 'vitest'
import { ledFaces, makeLed, rectangleSpace, LayoutSchema, baseLedFaces } from '@store/shared'
import { ledGeometry } from './led-mesh.ts'
import { editorReducer, initialEditorState } from '../workbench/editor-state.ts'

const space = rectangleSpace(6, 4, 3.2)
const faces = ledFaces(space, [])
it('转角屏的显示面法线和 UV 连续，平铺不复制画面', () => {
  const item = makeLed(
    faces.find((f) => f.corner)!,
    'led',
    { left: 3, columns: 8, rows: 4 },
  )!
  const g = ledGeometry(item, 1)
  const uv = g.getAttribute('uv')
  expect(uv.getX(0)).toBeCloseTo(0)
  expect(uv.getX(1)).toBeCloseTo(3 / 8)
  expect(uv.getX(2)).toBeCloseTo(1)
  expect(g.getAttribute('normal').getZ(0)).toBeCloseTo(1)
  expect(g.getAttribute('normal').getX(2)).toBeCloseTo(-1)
})
it('完整显示时裁掉显示面两侧而不拉伸视频', () => {
  const item = makeLed(faces[0]!, 'led', { fit: 'contain', columns: 16, rows: 4 })!
  const g = ledGeometry(item, 1)
  g.computeBoundingBox()
  expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeCloseTo(1.28)
})
it('编辑、撤销、方案重读、删除均以整块屏为单位', () => {
  const empty = initialEditorState(LayoutSchema.parse({ schemaVersion: 3, items: [] }))
  const item = makeLed(faces[0]!, 'led')!
  const state = editorReducer(empty, { type: 'putLed', item })
  const next = editorReducer(state, {
    type: 'putLed',
    item: makeLed(faces[0]!, 'led', { columns: 12 })!,
  })
  expect(next.layout.items).toHaveLength(1)
  expect(editorReducer(next, { type: 'undo' }).layout).toEqual(state.layout)
  expect(LayoutSchema.parse(JSON.parse(JSON.stringify(next.layout)))).toEqual(next.layout)
  expect(editorReducer(next, { type: 'remove', id: 'led' }).layout.items).toHaveLength(0)
})
it('内嵌屏随基层平移', () => {
  const fixture = {
    id: 'base',
    kind: 'hollow_partition' as const,
    cx: 2,
    cz: 1,
    w: 3,
    d: 0.2,
    h: 2,
  }
  const item = makeLed(baseLedFaces(fixture)[0]!, 'led')!
  const s = initialEditorState(
    LayoutSchema.parse({ schemaVersion: 3, items: [item], fixtures: [fixture] }),
  )
  const next = editorReducer(s, {
    type: 'moveFixture',
    id: 'base',
    cx: 3,
    cz: 1,
    group: 'test',
    snapTo: null,
  })
  expect(next.layout.items[0]!.cx).toBeCloseTo(item.cx + 1)
})
