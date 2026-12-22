import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { History } from 'lucide-react'
import { NODE_EDIT_HISTORY_LIMIT } from '@store/shared'
import type { NodeEditHistoryKind } from '@store/shared'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { useNodeEditHistory, useRestoreNodeEdit } from './api.ts'
import './node-edit-history.css'

interface NodeEditHistoryContextValue {
  projectId: string
  nodeId: string
  flush: () => Promise<boolean>
  onRestored: () => void
}

export const NodeEditHistoryContext = createContext<NodeEditHistoryContextValue | null>(null)

const actions: Record<NodeEditHistoryKind, string> = {
  layout: '调整布局',
  space: '修改空间',
  name: '修改名称',
  camera: '修改视角',
  restore: '恢复历史记录',
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' })

export function NodeEditHistoryButton({ restoreBlocked = false }: { restoreBlocked?: boolean }) {
  const history = useContext(NodeEditHistoryContext)
  return (
    history && (
      <NodeHistoryAction key={history.nodeId} {...history} restoreBlocked={restoreBlocked} />
    )
  )
}

function NodeHistoryAction({
  projectId,
  nodeId,
  flush,
  onRestored,
  restoreBlocked,
}: NodeEditHistoryContextValue & { restoreBlocked: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const entries = useNodeEditHistory(nodeId, open)
  const restore = useRestoreNodeEdit(projectId, nodeId)

  useEffect(() => {
    if (!open || !dialog.current) return
    if (dialog.current.showModal) dialog.current.showModal()
    else dialog.current.setAttribute('open', '')
  }, [open])

  async function show() {
    setError(undefined)
    restore.reset()
    setOpen(true)
    setBusy(true)
    try {
      if (await flush()) await entries.refetch()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function apply(editId: string) {
    const expectedLatestId = entries.data?.[0]?.id
    if (!expectedLatestId || busy || restoreBlocked || restore.isPending) return
    setBusy(true)
    setError(undefined)
    try {
      if (!(await flush())) throw new Error('当前修改还未保存，请完成保存后再恢复。')
      await restore.mutateAsync({ editId, expectedLatestId })
      setOpen(false)
      onRestored()
    } catch (failure) {
      setError(failure)
      void entries.refetch()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="with-icon" disabled={busy} onClick={() => void show()}>
        <History size={16} aria-hidden="true" />
        历史记录
      </button>
      {!open && <ErrorMessage error={error} />}
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="node-edit-history-dialog"
            aria-labelledby={titleId}
            onCancel={(event) => {
              event.preventDefault()
              if (!busy) setOpen(false)
            }}
          >
            <header>
              <h2 id={titleId}>历史记录</h2>
              <button type="button" disabled={busy} onClick={() => setOpen(false)}>
                关闭
              </button>
            </header>
            {entries.isPending && <p role="status">正在读取…</p>}
            {restoreBlocked && <p role="status">当前操作完成后即可恢复。</p>}
            <ErrorMessage error={error ?? entries.error} />
            {entries.data?.length ? (
              <>
                <p>最近 {NODE_EDIT_HISTORY_LIMIT} 步修改。恢复后，当前内容也会留在记录中。</p>
                <ol>
                  {entries.data.map((entry, index) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{actions[entry.kind]}</strong>
                        <time dateTime={entry.savedAt}>
                          {dateFormat.format(new Date(entry.savedAt))}
                        </time>
                      </div>
                      <button
                        type="button"
                        disabled={busy || restoreBlocked || entries.isFetching}
                        onClick={() => void apply(entry.id)}
                      >
                        回到 {index + 1} 步前
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              entries.data && <p>这个节点还没有修改记录。</p>
            )}
          </dialog>,
          document.body,
        )}
    </>
  )
}
