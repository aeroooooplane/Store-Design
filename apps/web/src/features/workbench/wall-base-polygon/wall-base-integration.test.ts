import { expect, it } from 'vitest'
import { fixtureOutline, mountedFixture, rectangleSpace, snapToFixtureOutline } from '@store/shared'
import type { Fixture, Layout, LayoutItem } from '@store/shared'
import { editorReducer, initialEditorState, placeCatalogItem } from '../editor-state.ts'
import { magnetSnap } from '../snap.ts'

const space = rectangleSpace(8, 5, 3.2)
const fixture: Fixture = {
  id: 'wall-polygon',
  kind: 'hollow_partition',
  cx: 4,
  cz: 2,
  w: 3,
  d: 2,
  h: 2.8,
  outline: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [1 / 6, 0.5],
    [1 / 6, -0.15],
    [-1 / 6, -0.15],
    [-1 / 6, 0.5],
    [-0.5, 0.5],
  ],
}
const logo: LayoutItem = {
  id: 'signage-test',
  assetId: null,
  name: '墙面字标',
  function: 'signage',
  placeholder: true,
  locked: false,
  cx: 0,
  cz: 0,
  rotation: 0,
  w: 0.4,
  d: 0.04,
  h: 0.24,
  mount: 'wall',
}

it('uses the actual concave faces for mounted models and rejects an empty cutout or open lease line', () => {
  const layout: Layout = { schemaVersion: 3, items: [], fixtures: [fixture], planning: null }
  const inside = placeCatalogItem(logo, layout, space, { point: [3.5, 2.5] })
  expect(inside).toMatchObject({ cx: 3.52, cz: 2.5, rotation: 270, mount: 'wall' })
  expect(mountedFixture(inside!, [fixture])?.id).toBe(fixture.id)
  expect(
    placeCatalogItem(logo, layout, space, {
      point: [4, 1.7],
      normal: [0, 1],
      fixtureId: fixture.id,
    }),
  ).toMatchObject({ cz: 1.72, mount: 'wall' })
  expect(placeCatalogItem(logo, layout, space, { point: [4, 3] })).toBeNull()
  expect(placeCatalogItem(logo, layout, space, { point: [4, 5] })).toBeNull()
})

it('snaps floor props to an actual inner face and gives physical support priority over the open lease line', () => {
  const prop = { id: 'table', w: 0.4, d: 0.4 }
  expect(magnetSnap(prop, 3.76, 2.53, [], space, [fixture])).toMatchObject({
    cx: 3.7,
    snappedX: true,
    snappedZ: false,
  })
  expect(magnetSnap(prop, 4, 3.24, [], space, [fixture]).snappedZ).toBe(false)
  const nearOpening = { ...fixture, cz: 3.94 }
  expect(magnetSnap(prop, 5, 5.19, [], space, [nearOpening])).toMatchObject({
    cz: 5.14,
    snappedZ: true,
  })
  expect(magnetSnap(prop, 5, 5.19, [], space).cz).toBe(5.2)
})

it('moves the wall and its mounted model in one undo step, including when an edge becomes slanted', () => {
  const mounted = snapToFixtureOutline(logo, [fixture], [], {
    point: [4, 1],
    normal: [0, -1],
    front: '+Z',
    reach: 0.035,
  })
  expect(mounted).not.toBeNull()
  const item = { ...logo, ...mounted, elevation: 1.85 }
  const base = editorReducer(
    initialEditorState({
      schemaVersion: 3,
      items: [item],
      fixtures: [fixture],
      planning: null,
    }),
    { type: 'select', id: fixture.id },
  )
  const changed = editorReducer(base, {
    type: 'editFixtureOutline',
    id: fixture.id,
    edit: { type: 'move', vertex: 1, point: [5.5, 1.3] },
  })
  const moved = changed.layout.items[0]!
  const updated = changed.layout.fixtures![0]!
  expect(fixtureOutline(updated)[1]).toEqual([5.5, 1.3])
  expect(mountedFixture(moved, [updated])?.id).toBe(fixture.id)
  expect(moved.rotation).not.toBe(item.rotation)
  expect(moved.elevation).toBe(item.elevation)
  const undone = editorReducer(changed, { type: 'undo' })
  expect(undone.layout).toBe(base.layout)
  expect(undone.selectedId).toBe(fixture.id)
  expect(editorReducer(undone, { type: 'redo' }).layout).toBe(changed.layout)
})
