import { useState } from 'react'
import type { Fixture, Point } from '@store/shared'
import { editFixtureOutline, fixtureOutline } from '@store/shared'
import type { FixtureOutlineEdit } from '@store/shared'
import type { WallBaseOutlineEditor } from './WallBaseOutlineFields.tsx'
import type { OutlineSelection } from './WallBaseOutlineLayer.tsx'

interface Options {
  fixture: Fixture | null
  onStartPlan: () => void
  onApply: (id: string, edit: FixtureOutlineEdit) => void
  snapPoint: (point: Point, fixtureId: string) => Point
}

/** Drag previews are ephemeral; release commits one shape change and therefore one undo step. */
export function useWallBaseOutline({ fixture, onStartPlan, onApply, snapPoint }: Options) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [selection, setSelection] = useState<OutlineSelection | null>(null)
  const [preview, setPreview] = useState<readonly Point[] | null>(null)
  const [error, setError] = useState('')
  const editing = !!fixture && fixture.id === activeId
  const points = fixture ? fixtureOutline(fixture) : []
  const currentSelection =
    editing && selection && selection.index < points.length ? selection : null

  function close() {
    setActiveId(null)
    setSelection(null)
    setPreview(null)
    setError('')
  }

  function select(next: OutlineSelection) {
    setSelection(next)
    setError('')
  }

  function apply(edit: FixtureOutlineEdit, commit: boolean) {
    if (!fixture || !editing) return
    const next = editFixtureOutline(fixture, edit)
    if ('error' in next) {
      setError(next.error)
      setPreview(null)
      return
    }
    setError('')
    if (commit) {
      setPreview(null)
      setSelection({ kind: 'vertex', index: next.selected })
      onApply(fixture.id, edit)
    } else {
      setPreview(fixtureOutline(next.fixture))
    }
  }

  function move(vertex: number, point: Point, commit: boolean, snap: boolean) {
    if (!fixture) return
    apply({ type: 'move', vertex, point: snap ? snapPoint(point, fixture.id) : point }, commit)
  }

  function remove() {
    if (currentSelection?.kind === 'vertex')
      apply({ type: 'remove', vertex: currentSelection.index }, true)
  }

  const editor: WallBaseOutlineEditor = {
    editing,
    selection: currentSelection,
    points,
    error: editing ? error : '',
    onToggle: () => {
      if (!fixture) return
      close()
      if (editing) return
      setActiveId(fixture.id)
      onStartPlan()
    },
    onInsert: () => {
      if (currentSelection?.kind === 'edge')
        apply({ type: 'insert', edge: currentSelection.index }, true)
    },
    onRemove: remove,
    onMove: (vertex, point) => move(vertex, point, true, false),
  }

  return {
    editor,
    close,
    layer: editing
      ? {
          points: preview ?? points,
          selection: currentSelection,
          onSelect: select,
          onMove: move,
          onCancelMove: () => {
            setPreview(null)
            setError('')
          },
        }
      : null,
    editingId: editing ? activeId : null,
    preview: editing ? preview : null,
  }
}
