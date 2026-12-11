import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router'
import type { DesignNode, FacadeConfig, Space } from '@store/shared'
import { nodeQuery, useUpdateNodeSpace } from './api.ts'
import { facadeQuickError } from './facade-quick-dimensions.ts'

type FacadeValue = FacadeConfig | undefined
export type FacadeEdit = (value: FacadeValue) => FacadeValue | string
type Draft = {
  value: FacadeValue
  history: FacadeValue[]
  provisional: boolean
  pending: boolean
}
type SaveStatus = 'idle' | 'saving' | 'failed'

export function useWorkbenchSaveBlocker(
  hasUnsaved: boolean | (() => boolean),
  flush: () => Promise<boolean>,
) {
  const blocker = useBlocker(hasUnsaved)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let active = true
    void flush().then((saved) => {
      if (!active) return
      if (saved) blocker.proceed()
      else blocker.reset()
    })
    return () => {
      active = false
    }
  }, [blocker, flush])
}

export function withFacade(space: Space, facade: FacadeValue): Space {
  const next = { ...space }
  if (facade) next.facade = facade
  else delete next.facade
  return next
}

/** One serial writer per node. While a request is in flight, keep the most recent edit visible. */
export function useFacadeAutosave(
  projectId: string,
  nodeId: string,
  space: Space,
  flushLayout: () => Promise<boolean>,
) {
  const client = useQueryClient()
  const { mutateAsync } = useUpdateNodeSpace(projectId, nodeId)
  const [draft, setDraft] = useState<Draft | null>(null)
  const current = useRef<Draft | null>(null)
  const queued = useRef<{ value: FacadeValue } | null>(null)
  const flight = useRef<Promise<boolean> | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [error, setError] = useState('')
  const [validation, setValidation] = useState('')

  function show(next: Draft | null) {
    current.current = next
    setDraft(next)
  }

  function drain(refresh = false): Promise<boolean> {
    if (flight.current) return flight.current
    if (!queued.current) return Promise.resolve(true)
    setStatus('saving')
    setError('')
    const layoutReady = flushLayout()
    const run = Promise.resolve()
      .then(async () => {
        if (!(await layoutReady)) throw new Error('请先保存当前排布，再重试门头修改。')
        let base =
          (refresh
            ? await client.fetchQuery({ ...nodeQuery(nodeId), staleTime: 0 })
            : client.getQueryData<DesignNode>(nodeQuery(nodeId).queryKey)
          )?.space ?? space
        while (queued.current) {
          const target = queued.current
          if (target.value) {
            const issue = facadeQuickError(base, target.value)
            if (issue) throw new Error(issue)
          }
          if (JSON.stringify(base.facade) !== JSON.stringify(target.value)) {
            const next = withFacade(base, target.value)
            const saved = await mutateAsync({ space: next, previousSpace: base })
            base = saved.node.space ?? next
          }
          if (queued.current === target) queued.current = null
        }
        if (current.current)
          show({
            ...current.current,
            value: base.facade,
            pending: false,
            provisional: !base.facade,
          })
        setStatus('idle')
        return true
      })
      .catch((caught: unknown) => {
        setStatus('failed')
        setError(caught instanceof Error ? caught.message : '门头保存失败，请重试。')
        return false
      })
      .finally(() => {
        flight.current = null
      })
    flight.current = run
    return run
  }

  const waitForSave = useCallback(
    () => flight.current ?? (queued.current ? Promise.resolve(false) : null),
    [],
  )

  useEffect(() => {
    if (!draft?.pending) return
    const warn = (event: BeforeUnloadEvent) => {
      if (queued.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draft?.pending])

  const open = useCallback((value: FacadeValue, provisional: boolean) => {
    const next = { value, provisional, pending: false, history: [] }
    current.current = next
    setDraft(next)
    setValidation('')
    setError('')
    setStatus('idle')
  }, [])

  function submit(next: Draft) {
    show({ ...next, pending: true })
    queued.current = { value: next.value }
    void drain(status === 'failed')
  }

  function change(edit: FacadeEdit) {
    const draft = current.current
    if (!draft) return
    const previous = draft.provisional || draft.pending ? draft.value : space.facade
    const value = edit(previous)
    if (typeof value === 'string') {
      setValidation(value)
      return
    }
    if (value) {
      const issue = facadeQuickError(space, value)
      if (issue) {
        setValidation(issue)
        return
      }
    }
    setValidation('')
    if (JSON.stringify(value) === JSON.stringify(previous)) return
    const next = { ...draft, value, history: [...draft.history, previous] }
    if (draft.provisional) show(next)
    else submit(next)
  }

  function create() {
    const draft = current.current
    if (!draft?.provisional || !draft.value || validation) return
    submit({ ...draft, provisional: false, history: [undefined] })
  }

  function undo() {
    const draft = current.current
    if (!draft) return
    setValidation('')
    if (!draft.history.length) return
    const value = draft.history.at(-1)
    const next = { ...draft, value, history: draft.history.slice(0, -1) }
    if (draft.provisional) show(next)
    else submit(next)
  }

  return {
    preview: draft && (draft.provisional || draft.pending) ? withFacade(space, draft.value) : space,
    pending: draft?.pending ?? false,
    provisional: draft?.provisional ?? false,
    canUndo: !!draft?.history.length || !!validation,
    saving: status === 'saving',
    failed: status === 'failed',
    error: validation || error,
    valid: !validation,
    open,
    change,
    create,
    undo,
    reject: setValidation,
    retry: () => void drain(true),
    waitForSave,
  }
}
