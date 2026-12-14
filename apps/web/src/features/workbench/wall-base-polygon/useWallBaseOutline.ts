import { angledEdge, dragEdge, dragVertex } from './wall-edge.ts'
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
  const [orth, setOrth] = useState(false)
  const [lock, setLock] = useState(false)
  const editing = !!fixture && (fixture.id === activeId || !!fixture.outline)
  const points = fixture ? fixtureOutline(fixture) : []
  const currentSelection =
    editing && selection && selection.index < points.length ? selection : null
  const edge = currentSelection?.index ?? 0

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
      setSelection({ kind: edit.type === 'edge' ? 'edge' : 'vertex', index: next.selected })
      onApply(fixture.id, edit)
    } else {
      setPreview(fixtureOutline(next.fixture))
    }
  }

  function move(vertex: number, point: Point, commit: boolean, snap: boolean) {
    if (!fixture) return
    const target = snap && !lock ? snapPoint(point, fixture.id) : point
    apply(
      {
        type: 'move',
        vertex,
        point: dragVertex(points, vertex, target, snap && orth, snap && lock),
      },
      commit,
    )
  }

  function angle(index: number, value?: number) {
    const edit = angledEdge(points, index, value)
    if (typeof edit === 'string') setError(edit)
    else apply(edit, true)
  }

  function remove() {
    if (currentSelection?.kind === 'vertex')
      apply({ type: 'remove', vertex: currentSelection.index }, true)
  }

  const editor: WallBaseOutlineEditor = {
    editing,
    selection: currentSelection,
    points: preview ?? points,
    edge,
    orth,
    lock,
    onOrth: () => setOrth(!orth),
    onLock: () => setLock(!lock),
    onEdge: (index) => select({ kind: 'edge', index }),
    onAngle: (value) => angle(edge, value),
    error: editing ? error : '',
    onToggle: () => {
      if (!fixture) return
      close()
      if (editing) {
        if (fixture.outline) onApply(fixture.id, { type: 'rectangle' })
        return
      }
      setActiveId(fixture.id)
      onStartPlan()
    },
    onInsert: () => {
      apply({ type: 'insert', edge }, true)
    },
    onRemove: remove,
  }

  return {
    editor,
    close,
    layer: editing
      ? {
          points: preview ?? points,
          selection: currentSelection ?? { kind: 'edge' as const, index: edge },
          onSelect: select,
          onCorrect: (index: number) => angle(index),
          onEdgeMove: (index: number, delta: Point, commit: boolean, snap: boolean) =>
            apply(dragEdge(points, index, delta, orth && snap, lock && snap), commit),
          onMove: move,
          onCancelMove: () => {
            setPreview(null)
            setError('')
          },
        }
      : null,
    editingId: editing ? fixture.id : null,
    preview: editing ? preview : null,
  }
}
