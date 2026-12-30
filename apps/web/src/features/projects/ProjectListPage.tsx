import { DirectoryDrawer } from '../directory/DirectoryDrawer.tsx'
import { DirectoryMenu } from '../directory/DirectoryMenu.tsx'
import '../directory/directory-workspace.css'
import './project-row-menu.css'
import { useDeferredValue, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { MARKET_LABELS, STORE_TYPE_LABELS } from '@store/shared'
import { isBoldSite, isProjectPilot } from '../../api/deployment.ts'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { ArchiveRestore, History, ArrowLeft, Trash2, Upload, Copy, X } from 'lucide-react'
import { formatDateTime } from '../../lib/format.ts'
import { CreateProjectForm } from './CreateProjectForm.tsx'
import {
  PAGE_SIZE,
  useImportProject,
  useProjectList,
  useSetProjectDeleted,
  useCopyToHistory,
} from './queries.ts'
import type { ProjectListParams } from './queries.ts'

const STATUS_TABS: { value: ProjectListParams['status']; label: string }[] = [
  { value: 'active', label: '项目' },
  { value: 'deleted', label: '回收站' },
]

export function ProjectListPage() {
  const [params] = useSearchParams()
  const historyMode = !isBoldSite && params.get('view') === 'history'
  return <Directory key={String(historyMode)} historyMode={historyMode} />
}
function Directory({ historyMode }: { historyMode: boolean }) {
  const copy = useCopyToHistory()
  const [status, setStatus] = useState<ProjectListParams['status']>(
    historyMode ? 'history' : 'active',
  )
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const q = useDeferredValue(search)
  const list = useProjectList({ q, status, page })
  const setDeleted = useSetProjectDeleted()
  const importProject = useImportProject()
  const fileInput = useRef<HTMLInputElement>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  const imported = importProject.data

  const importButton = !isProjectPilot && (
    <span className="toolbar-end">
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label="选择项目文件"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file)
            importProject.mutate(file, {
              onSuccess: () => {
                setDrawerOpen(false)
                setPage(1)
                setSearch('')
                setStatus('active')
              },
            })
          e.target.value = ''
        }}
      />
      <button
        type="button"
        className="with-icon directory-import"
        aria-label={importProject.isPending ? '正在导入项目' : '导入项目'}
        title="导入本系统导出的项目文件，或旧版工作台的备份"
        disabled={creating || importProject.isPending}
        onClick={() => fileInput.current?.click()}
      >
        <Upload size={16} aria-hidden="true" />
        <span className="directory-import-label">
          {importProject.isPending ? '正在导入…' : '导入项目'}
        </span>
      </button>
    </span>
  )
  const total = list.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <main className="page directory-page">
      <section className="directory-workspace">
        <header className="page-header">
          <h1>{historyMode ? '历史项目' : '项目'}</h1>
          <div className="directory-heading-actions">
            {isBoldSite ? (
              importButton
            ) : (
              <button
                type="button"
                className="with-icon directory-import"
                aria-label={historyMode ? '返回项目' : '历史项目'}
                title={historyMode ? '返回项目' : '历史项目'}
                onClick={() => void navigate(historyMode ? '/' : '/?view=history')}
              >
                {historyMode ? <ArrowLeft size={16} /> : <History size={16} />}
                <span className="directory-import-label">
                  {historyMode ? '返回项目' : '历史项目'}
                </span>
              </button>
            )}
            {!historyMode && (
              <button type="button" className="primary" onClick={() => setDrawerOpen(true)}>
                新建项目
              </button>
            )}
          </div>
        </header>
        <div className="toolbar">
          {historyMode ? (
            <span>复刻案例和项目副本可独立编辑。</span>
          ) : (
            <div className="tabs" role="group" aria-label="项目状态">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={status === tab.value}
                  onClick={() => {
                    setDeleteId(null)
                    setStatus(tab.value)
                    setPage(1)
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          <input
            type="search"
            aria-label="按名称搜索"
            placeholder="按名称搜索"
            value={search}
            onChange={(e) => {
              setDeleteId(null)
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>

        <ErrorMessage
          error={
            list.error ??
            setDeleted.error ??
            copy.error ??
            (drawerOpen ? null : importProject.error)
          }
        />

        {copy.isPending && (
          <p className="notice" role="status">
            正在复制项目…
          </p>
        )}
        {copy.data && (
          <p className="notice" role="status">
            已将「{copy.data.name}」复制到历史项目，原项目保留。
            <Link to={'/projects/' + copy.data.id}>打开副本</Link>
          </p>
        )}
        {imported && (
          <div className="notice" role="status">
            已导入为新项目「{imported.project.name}」（{imported.nodesImported} 个节点
            {imported.draftImported ? '，含草稿' : ''}）。
            <Link to={`/projects/${imported.project.id}`}>打开</Link>
            {imported.warnings.length > 0 && (
              <ul className="import-warnings">
                {imported.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {list.isPending ? (
          <p className="notice">正在加载…</p>
        ) : list.data && list.data.items.length === 0 ? (
          <p className="notice">
            {search.trim()
              ? '没有匹配的名称。'
              : status === 'active'
                ? '还没有项目，点击右上角新建。'
                : historyMode
                  ? '还没有历史项目。在项目列表的「更多操作」中选择「复制到历史项目」。'
                  : '回收站是空的。'}
          </p>
        ) : list.data ? (
          <div className="project-table-scroll" role="region" aria-label="项目列表" tabIndex={0}>
            <table className="projects">
              <thead className="directory-head">
                <tr>
                  <th>项目名称</th>
                  <th>店铺类型</th>
                  <th>更新时间</th>
                  <th aria-label="操作" />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((project) => (
                  <tr
                    key={project.id}
                    className={project.deletedAt === null ? 'open-row' : undefined}
                    onClick={(event) => {
                      // Buttons and links in the row keep their own action; only the blank cells open it.
                      if (project.deletedAt !== null) return
                      if (
                        (event.target as HTMLElement).closest('a, button, input, select, details')
                      )
                        return
                      void navigate(`/projects/${project.id}`)
                    }}
                  >
                    <td className="project-name">
                      {project.deletedAt === null ? (
                        <Link
                          className="directory-name project-row-link"
                          to={`/projects/${project.id}`}
                        >
                          {project.name}
                        </Link>
                      ) : (
                        <span className="directory-name">{project.name}</span>
                      )}
                      <span className="directory-meta">
                        <span>{MARKET_LABELS[project.market]}</span>
                        <span className={project.siStyle === 'SI2.0' ? 'tag si-2' : 'tag'}>
                          {project.siStyle}
                        </span>
                      </span>
                    </td>
                    <td className="directory-kind">
                      {project.storeType ? STORE_TYPE_LABELS[project.storeType] : '待设置'}
                    </td>
                    <td className="directory-time">{formatDateTime(project.updatedAt)}</td>
                    <td
                      className={
                        historyMode
                          ? 'actions project-row-actions history-row-actions'
                          : status === 'active'
                            ? 'actions project-row-actions'
                            : 'actions'
                      }
                    >
                      <DirectoryMenu
                        trigger={
                          historyMode
                            ? {
                                label: '移入回收站',
                                icon: <Trash2 size={16} aria-hidden="true" />,
                                onOpen: () => {
                                  if (!setDeleted.isPending) setDeleted.reset()
                                  setDeleteId(project.id)
                                },
                              }
                            : undefined
                        }
                        onClose={() => {
                          if (deleteId === project.id) setDeleteId(null)
                        }}
                      >
                        {project.deletedAt === null ? (
                          <>
                            {!isBoldSite && !historyMode && deleteId !== project.id && (
                              <button
                                type="button"
                                className="with-icon"
                                title="复制当前设计和草稿，原项目保留"
                                disabled={copy.isPending || setDeleted.isPending}
                                onClick={(e) => {
                                  const menu = e.currentTarget.closest('details')
                                  if (menu) {
                                    menu.open = false
                                    menu.querySelector('summary')?.focus()
                                  }
                                  copy.mutate(project)
                                }}
                              >
                                <Copy size={16} aria-hidden="true" />
                                复制到历史项目
                              </button>
                            )}
                            {deleteId === project.id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={setDeleted.isPending}
                                  className="with-icon project-trash"
                                  onClick={() =>
                                    setDeleted.mutate(
                                      { project, deleted: true },
                                      { onSuccess: () => setDeleteId(null) },
                                    )
                                  }
                                >
                                  <Trash2 size={16} aria-hidden="true" />
                                  {setDeleted.isPending ? '正在移入…' : '确认移入'}
                                </button>
                                <button
                                  type="button"
                                  disabled={setDeleted.isPending}
                                  className="with-icon"
                                  autoFocus
                                  onClick={(event) => {
                                    const menu = event.currentTarget.closest('details')
                                    if (menu) {
                                      if (historyMode) menu.open = false
                                      menu.querySelector('summary')?.focus()
                                    }
                                    setDeleteId(null)
                                  }}
                                >
                                  <X size={16} aria-hidden="true" />
                                  取消
                                </button>
                              </>
                            ) : (
                              !historyMode && (
                                <button
                                  type="button"
                                  className="with-icon project-trash"
                                  disabled={setDeleted.isPending}
                                  onClick={() => {
                                    setDeleted.reset()
                                    setDeleteId(project.id)
                                  }}
                                >
                                  <Trash2 size={16} aria-hidden="true" />
                                  移入回收站
                                </button>
                              )
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            className="with-icon"
                            disabled={setDeleted.isPending}
                            onClick={() => setDeleted.mutate({ project, deleted: false })}
                          >
                            <ArchiveRestore size={16} aria-hidden="true" />
                            {project.isHistorical ? '恢复至历史项目' : '恢复'}
                          </button>
                        )}
                      </DirectoryMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
      <footer className="directory-footer">
        <span>
          共 {total} 个{historyMode ? '历史项目' : status === 'active' ? '项目' : '已删除项目'}
        </span>
        {pages > 1 ? (
          <nav className="pager" aria-label="分页">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setDeleteId(null)
                setPage(page - 1)
              }}
            >
              上一页
            </button>
            <span>
              第 {page} / {pages} 页，共 {total} 个
            </span>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => {
                setDeleteId(null)
                setPage(page + 1)
              }}
            >
              下一页
            </button>
          </nav>
        ) : null}
      </footer>
      {drawerOpen && (
        <DirectoryDrawer
          title="新建项目"
          busy={creating || importProject.isPending}
          onClose={() => setDrawerOpen(false)}
        >
          <fieldset
            style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
            disabled={importProject.isPending}
          >
            <CreateProjectForm onCreated={() => setDrawerOpen(false)} onBusyChange={setCreating} />
          </fieldset>
          {!isBoldSite && (
            <>
              <ErrorMessage error={importProject.error} />
              {importButton}
            </>
          )}
        </DirectoryDrawer>
      )}
    </main>
  )
}
