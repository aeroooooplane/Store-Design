import { useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { MARKETS, MARKET_LABELS, SI_STYLES } from '@store/shared'
import type { DisplayTaskCreate } from '@store/shared'
import { DisplayVersionSelect } from './DisplayVersionSelect.tsx'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { formatDateTime } from '../../lib/format.ts'
import { DirectoryDrawer } from '../directory/DirectoryDrawer.tsx'
import { DirectoryMenu } from '../directory/DirectoryMenu.tsx'
import '../directory/directory-workspace.css'
import '../projects/project-row-menu.css'
import {
  useCreateDisplayTask,
  useDeleteDisplayTask,
  useDisplayRules,
  useDisplayTasks,
  useRestoreDisplayTask,
} from './queries.ts'

export function DisplayTasksPage() {
  const [status, setStatus] = useState<'active' | 'deleted'>('active'),
    [search, setSearch] = useState(''),
    [drawer, setDrawer] = useState(false),
    [deleteId, setDeleteId] = useState<string | null>(null)
  const tasks = useDisplayTasks(status),
    rules = useDisplayRules(),
    create = useCreateDisplayTask(),
    remove = useDeleteDisplayTask(),
    restore = useRestoreDisplayTask(),
    navigate = useNavigate()
  const [form, setForm] = useState<DisplayTaskCreate>({
    name: '',
    market: 'domestic',
    siStyle: 'SI2.0',
  })
  const closeDrawer = () => {
    setDrawer(false)
    setForm({ name: '', market: 'domestic', siStyle: 'SI2.0' })
    create.reset()
  }
  const items = tasks.data?.filter((t) =>
    t.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  return (
    <main className="page directory-page">
      <section className="directory-workspace">
        <header className="page-header">
          <h1>展陈</h1>
          <button type="button" className="primary" onClick={() => setDrawer(true)}>
            新建展陈
          </button>
        </header>
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="展陈状态">
            {(['active', 'deleted'] as const).map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={status === s}
                onClick={() => {
                  setStatus(s)
                  setDeleteId(null)
                }}
              >
                {s === 'active' ? '展陈' : '回收站'}
              </button>
            ))}
          </div>
          <input
            type="search"
            aria-label="按名称搜索"
            placeholder="按名称搜索"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setDeleteId(null)
            }}
          />
        </div>
        <ErrorMessage error={tasks.error ?? remove.error ?? restore.error} />
        {tasks.isPending ? (
          <p className="notice">正在加载…</p>
        ) : items && items.length > 0 ? (
          <div className="project-table-scroll" role="region" aria-label="展陈列表">
            <table className="projects">
              <thead className="directory-head">
                <tr>
                  <th>展陈名称</th>
                  <th>展陈桌数</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => (
                  <tr
                    key={t.id}
                    className={status === 'active' ? 'open-row' : undefined}
                    onClick={(e) => {
                      if (
                        status === 'active' &&
                        !(e.target as HTMLElement).closest('a,button,input,select,details')
                      )
                        void navigate(`/display/${t.id}`)
                    }}
                  >
                    <td>
                      {status === 'active' ? (
                        <Link className="directory-name project-row-link" to={`/display/${t.id}`}>
                          {t.name}
                        </Link>
                      ) : (
                        <span className="directory-name">{t.name}</span>
                      )}
                      <span className="directory-meta">
                        <span>{MARKET_LABELS[t.market]}</span>
                        <span className={t.siStyle === 'SI2.0' ? 'tag si-2' : 'tag'}>
                          {t.siStyle}
                        </span>
                        {t.exported && <span className="tag">已生成</span>}
                      </span>
                    </td>
                    <td className="directory-kind">{t.tables} 张桌子</td>
                    <td className="directory-time">{formatDateTime(t.updatedAt)}</td>
                    <td
                      className={
                        status === 'active'
                          ? 'actions project-row-actions history-row-actions'
                          : 'actions'
                      }
                    >
                      <DirectoryMenu
                        trigger={
                          status === 'active'
                            ? {
                                label: '移入回收站',
                                icon: <Trash2 size={16} aria-hidden="true" />,
                                onOpen: () => {
                                  if (!remove.isPending) remove.reset()
                                  setDeleteId(t.id)
                                },
                              }
                            : undefined
                        }
                        onClose={() => {
                          if (deleteId === t.id) setDeleteId(null)
                        }}
                      >
                        {status === 'deleted' ? (
                          <button
                            type="button"
                            disabled={restore.isPending}
                            onClick={() => restore.mutate(t.id)}
                          >
                            恢复
                          </button>
                        ) : (
                          deleteId === t.id && (
                            <>
                              <button
                                type="button"
                                className="with-icon project-trash"
                                disabled={remove.isPending}
                                onClick={() => remove.mutate(t.id)}
                              >
                                <Trash2 size={16} aria-hidden="true" />
                                {remove.isPending ? '正在移入…' : '确认移入'}
                              </button>
                              <button
                                type="button"
                                className="with-icon"
                                disabled={remove.isPending}
                                autoFocus
                                onClick={(event) => {
                                  const menu = event.currentTarget.closest('details')
                                  if (menu) {
                                    menu.open = false
                                    menu.querySelector('summary')?.focus()
                                  }
                                }}
                              >
                                <X size={16} aria-hidden="true" />
                                取消
                              </button>
                            </>
                          )
                        )}
                      </DirectoryMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="notice">
            {search
              ? '没有匹配的名称。'
              : status === 'deleted'
                ? '回收站是空的。'
                : '还没有展陈，点击右上角新建。'}
          </p>
        )}
      </section>
      <footer className="directory-footer">
        <span>
          共 {items?.length ?? 0} 个{status === 'active' ? '展陈' : '已删除展陈'}
        </span>
      </footer>
      {drawer && (
        <DirectoryDrawer title="新建展陈" busy={create.isPending} onClose={closeDrawer}>
          <form
            className="create-form"
            aria-label="新建展陈"
            onSubmit={(e) => {
              e.preventDefault()
              if (!form.name.trim()) return
              create.mutate(
                { ...form, name: form.name.trim() },
                {
                  onSuccess: (t) => {
                    setDrawer(false)
                    void navigate(`/display/${t.id}`)
                  },
                },
              )
            }}
          >
            <label>
              展陈名称
              <input
                maxLength={100}
                value={form.name}
                placeholder="输入门店名称"
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label>
              市场
              <select
                value={form.market}
                onChange={(e) =>
                  setForm({ ...form, market: e.target.value as DisplayTaskCreate['market'] })
                }
              >
                {MARKETS.map((m) => (
                  <option key={m} value={m}>
                    {MARKET_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              SI 版本
              <select
                value={form.siStyle}
                onChange={(e) =>
                  setForm({ ...form, siStyle: e.target.value as DisplayTaskCreate['siStyle'] })
                }
              >
                {SI_STYLES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {rules.data && (
              <DisplayVersionSelect
                view={rules.data}
                value={form.ruleVersion}
                onChange={(ruleVersion) => setForm({ ...form, ruleVersion })}
              />
            )}
            <button
              type="submit"
              className="primary"
              disabled={!form.name.trim() || create.isPending}
            >
              新建展陈
            </button>
            <ErrorMessage error={rules.error ?? create.error} />
          </form>
        </DirectoryDrawer>
      )}
    </main>
  )
}
