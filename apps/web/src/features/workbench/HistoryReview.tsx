import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { LayoutSchema, type Layout } from '@store/shared'
import './history-review.css'

type Paper = { uploadId: string; x: number; z: number; width: number }
type Result = {
  uploads: Array<{ id: string; fileId: string; page: number | null; width: number; height: number }>
  records: Array<{
    id: string
    action: keyof typeof actions
    createdAt: string
    detail: { paper: Paper | null; layout: Layout; note: string }
  }>
}
const actions = { align: '原图定位', confirm: '确认本版', revise: '需要修改' }
function diff(before: Layout, after: Layout) {
  const rows: string[] = []
  for (const group of ['fixtures', 'items'] as const) {
    const left = before[group] ?? [],
      right = after[group] ?? []
    for (const [i, x] of left.entries()) {
      const y = right.find((o) => o.id === x.id)
      const label = 'name' in x ? x.name : '墙面基层 ' + (i + 1)
      if (!y) {
        rows.push('移除 ' + label)
        continue
      }
      const shifts = (['cx', 'cz', 'w', 'd', 'h', 'rotation'] as const)
        .map((k, j) => {
          const d = Math.round(((y[k] ?? 0) - (x[k] ?? 0)) * (j === 5 ? 1 : 1000))
          return d
            ? ['X', 'Z', '宽', '深', '高', '旋转'][j] +
                (d > 0 ? '+' : '') +
                d +
                (j === 5 ? '°' : ' mm')
            : ''
        })
        .filter(Boolean)
      if (shifts.length || JSON.stringify(x) !== JSON.stringify(y))
        rows.push(label + ' · ' + (shifts.join('，') || '属性调整'))
    }
    for (const y of right)
      if (!left.some((x) => x.id === y.id)) rows.push('新增 ' + ('name' in y ? y.name : '墙面基层'))
  }
  return rows.join('\n') || '与初稿一致'
}
export function useHistoryReview(
  enabled: boolean,
  project: string,
  node: string,
  initial: Layout,
  current: Layout,
  flush: () => Promise<boolean>,
  plan: boolean,
) {
  const path = '/api/v1/projects/' + project + '/nodes/' + node + '/reviews'
  const q = useQuery({
    queryKey: ['history-review', project, node],
    enabled,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const r = await fetch(path, { cache: 'no-store' })
      if (!r.ok) throw Error('记录无法读取')
      const data = (await r.json()) as Result
      for (const r of data.records) r.detail.layout = LayoutSchema.parse(r.detail.layout)
      return data
    },
  })
  const [settings, set] = useState<{
    path: string
    paper?: Paper
    open?: boolean
    note?: string
    msg?: string
    busy?: boolean
  }>({ path })
  const state = settings.path === path ? settings : { path }
  const update = (patch: Partial<typeof settings>) =>
    set((old) => ({ ...(old.path === path ? old : { path }), ...patch }))
  const key = 'history-paper:' + path
  const [pref, change] = useState({
    key,
    alpha: enabled ? Number(localStorage.getItem(key) ?? 40) : 40,
  })
  const alpha = pref.key === key ? pref.alpha : Number(localStorage.getItem(key) ?? 40)
  function opacity(n: number) {
    change({ key, alpha: n })
    localStorage.setItem(key, String(n))
  }
  const records = q.data?.records ?? [],
    uploads = q.data?.uploads ?? []
  const last = records[0],
    review = records.find((r) => r.action !== 'align')
  const paper = state.paper ?? last?.detail.paper
  const image = uploads.find((u) => u.id === paper?.uploadId)
  const url = image ? '/api/v1/files/' + image.fileId : ''
  const changed =
    review && JSON.stringify(review.detail.layout) !== JSON.stringify(LayoutSchema.parse(current))
  const status = !review
    ? '未审核'
    : changed
      ? '有新修改'
      : review.action === 'confirm'
        ? '已确认'
        : '待修改'
  async function save(action: keyof typeof actions) {
    update({ busy: true, msg: '正在保存…' })
    try {
      if (!(await flush())) throw Error('请先处理未保存的草稿')
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          previous: last?.id ?? null,
          layout: current,
          paper: paper ?? null,
          note: state.note ?? '',
        }),
      })
      if (!response.ok)
        throw Error(
          response.status === 409 ? '版本已变化，请刷新后复核' : '未保存，请检查原图定位和审核内容',
        )
      await q.refetch()
      update({ msg: '已保存 · ' + actions[action], note: '', busy: false })
    } catch (e) {
      update({ busy: false, msg: e instanceof Error ? e.message : '保存失败' })
    }
  }
  if (!enabled) return {}
  return {
    underlay:
      plan && image && paper && alpha > 0 ? (
        <image
          className="history-paper"
          href={url}
          x={paper.x}
          y={paper.z}
          width={paper.width}
          height={(paper.width * image.height) / image.width}
          pointerEvents="none"
          opacity={alpha / 100}
        />
      ) : null,
    controls: (
      <span className="review-tools">
        {plan && image && (
          <>
            <label>
              <input type="checkbox" checked={alpha > 0} onChange={() => opacity(alpha ? 0 : 40)} />
              原图叠加
            </label>
            <input
              type="range"
              aria-label="原图不透明度"
              min={0}
              max={100}
              value={alpha}
              onChange={(e) => opacity(+e.target.value)}
            />
            {alpha}%
          </>
        )}
        <button type="button" onClick={() => update({ open: !state.open })}>
          原图与审核 · {q.isError ? '加载失败' : status}
        </button>
      </span>
    ),
    panel: state.open && (
      <aside className="review-panel" aria-label="原图与审核">
        <header>
          <strong>原图与审核</strong>
          <button onClick={() => update({ open: false })}>收起</button>
        </header>
        {!q.data ? (
          <button onClick={() => void q.refetch()}>重新读取</button>
        ) : (
          <>
            {uploads.length ? (
              <select
                aria-label="选择本项目图纸"
                value={image?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) {
                    update({ paper: { uploadId: e.target.value, x: 0, z: 0, width: 10 } })
                    if (!alpha) opacity(40)
                  }
                }}
              >
                <option value="" disabled>
                  选择本项目图纸
                </option>
                {uploads.map((u, i) => (
                  <option key={u.id} value={u.id}>
                    图纸 {i + 1} {u.page ? '· 第 ' + u.page + ' 页' : ''} · {u.width} × {u.height}
                  </option>
                ))}
              </select>
            ) : (
              <p>
                先在项目图纸中上传平面图，再
                <button onClick={() => void q.refetch()}>刷新图纸</button>
              </p>
            )}
            {paper && image && (
              <>
                <a href={url} target="_blank" rel="noreferrer">
                  <img src={url} alt="原始图纸，点击查看整页" />
                </a>
                <details open={!last}>
                  <summary>校准左上角与整图宽度（mm）</summary>
                  <div className="paper-fields">
                    {(['x', 'z', 'width'] as const).map((k, i) => (
                      <label key={paper.uploadId + k}>
                        {['水平 X', '垂直 Z', '整图宽'][i]}
                        <input
                          type="number"
                          step="any"
                          defaultValue={Number((paper[k] * 1000).toFixed(5))}
                          onChange={(e) => {
                            const n = e.currentTarget.valueAsNumber
                            if (Number.isFinite(n) && (k !== 'width' || n > 0))
                              update({ paper: { ...paper, [k]: n / 1000 } })
                          }}
                        />
                      </label>
                    ))}
                  </div>
                  <button disabled={state.busy} onClick={() => void save('align')}>
                    仅保存定位
                  </button>
                </details>
              </>
            )}
            <details open>
              <summary>相对初稿的修改</summary>
              <p>{diff(initial, current)}</p>
            </details>
            <textarea
              placeholder="审核意见（可选）"
              aria-label="审核意见"
              maxLength={1000}
              value={state.note ?? ''}
              onChange={(e) => update({ note: e.target.value })}
            />
            <footer>
              <button disabled={state.busy} onClick={() => void save('revise')}>
                需要修改
              </button>
              <button disabled={state.busy} onClick={() => void save('confirm')}>
                确认本版
              </button>
            </footer>
            <div role="status">{state.msg}</div>
            <strong>记录 · {records.length}</strong>
            {records.map((r) => (
              <details key={r.id}>
                <summary>
                  {actions[r.action]} · {new Date(r.createdAt).toLocaleString()}
                </summary>
                <p>
                  {r.detail.note}\n{diff(initial, r.detail.layout)}
                </p>
              </details>
            ))}
          </>
        )}
      </aside>
    ),
  }
}
