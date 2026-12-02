import { expect, it } from 'vitest'
import { LayoutSchema, wallArtAsset } from '@store/shared'
import { editorReducer, initialEditorState } from '../editor-state.ts'

const image = {
  fileId: '00000000-0000-4000-8000-000000000001',
  name: '画面',
  width: 800,
  height: 1200,
  fit: 'contain' as const,
}
function state() {
  const asset = wallArtAsset()
  return initialEditorState(
    LayoutSchema.parse({
      schemaVersion: 3,
      planning: null,
      fixtures: [],
      items: [1, 2].map((n) => ({
        id: 'lightbox-' + n,
        assetId: asset.id,
        function: asset.function,
        name: asset.name,
        cx: n * 2,
        cz: 1,
        rotation: 0,
        ...asset.footprint,
      })),
    }),
  )
}
it('实例画面支持撤销重做、恢复默认和序列化，同款实例保持独立', () => {
  const before = state()
  const changed = editorReducer(before, { type: 'setArtwork', id: 'lightbox-1', artwork: image })
  expect(changed.dirty).toBe(true)
  expect(changed.past).toHaveLength(1)
  expect(changed.layout.items[1]).toBe(before.layout.items[1])
  expect(LayoutSchema.parse(JSON.parse(JSON.stringify(changed.layout))).items[0]?.artwork).toEqual(
    image,
  )
  expect(editorReducer(changed, { type: 'undo' }).layout).toEqual(before.layout)
  expect(editorReducer(editorReducer(changed, { type: 'undo' }), { type: 'redo' }).layout).toEqual(
    changed.layout,
  )
  const reset = editorReducer(changed, { type: 'setArtwork', id: 'lightbox-1', artwork: null })
  expect(reset.layout.items[0]?.artwork).toBeNull()
  expect(editorReducer(reset, { type: 'undo' }).layout.items[0]?.artwork).toEqual(image)
})
it('已删除、锁定和不支持画面的道具不接受晚到上传结果', () => {
  const current = state()
  expect(editorReducer(current, { type: 'setArtwork', id: 'missing', artwork: image })).toBe(
    current,
  )
  current.layout.items[0]!.locked = true
  expect(editorReducer(current, { type: 'setArtwork', id: 'lightbox-1', artwork: image })).toBe(
    current,
  )
  current.layout.items[0]!.locked = false
  current.layout.items[0]!.function = 'seating'
  current.layout.items[0]!.assetId = 'asset-1'
  current.layout.items[0]!.name = '坐凳'
  expect(editorReducer(current, { type: 'setArtwork', id: 'lightbox-1', artwork: image })).toBe(
    current,
  )
})
