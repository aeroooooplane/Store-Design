import { editFixtureOutline, followFixtureOutline } from '@store/shared'
import type { FixtureOutlineEdit, Layout } from '@store/shared'

export function applyWallBaseOutline(layout: Layout, id: string, edit: FixtureOutlineEdit): Layout {
  const before = layout.fixtures?.find((fixture) => fixture.id === id)
  if (!before) return layout
  const result = editFixtureOutline(before, edit)
  if ('error' in result) return layout
  return {
    ...layout,
    fixtures: layout.fixtures?.map((fixture) => (fixture.id === id ? result.fixture : fixture)),
    items: followFixtureOutline(layout.items, before, result.fixture, edit),
  }
}
