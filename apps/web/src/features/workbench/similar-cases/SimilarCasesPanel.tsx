import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SimilarCaseIndexSchema, SHOP_TYPE_LABELS, similarCaseIndexId } from '@store/shared'
import type { Point, SimilarCase, SimilarCaseShell } from '@store/shared'
import { bounds, prepareCases, rankCases } from './matching.ts'
import type { caseQuery, CaseMatch, Dimensions } from './matching.ts'
import './similar-cases.css'

const filePath = (fileId: string) => '/api/v1/files/' + fileId
const normalName = (name: string) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')
const dimensions = ({ major, minor, area }: Dimensions) =>
  major.toFixed(1) + ' × ' + minor.toFixed(1) + ' m · ' + area.toFixed(1) + ' m²'

function describe(match: CaseMatch, scaled: boolean) {
  if (!scaled) return '当前比例未校准，仅比较轮廓。'
  const a = match.query.size
  const b = match.example.size
  const difference = Math.round(((b.area - a.area) / a.area) * 100)
  const size =
    Math.abs(difference) <= 5
      ? '面积接近'
      : '案例面积' + (difference > 0 ? '大' : '小') + Math.abs(difference) + '%'
  return [match.shape >= 0.84 ? '轮廓接近' : '轮廓有差异', size].join(' · ')
}

function fitText(fit: number | null, label: string) {
  if (fit === null) return '案例' + label + '待核对'
  return label + (fit >= 0.73 ? '接近' : '有差异')
}

async function loadIndex(signal: AbortSignal) {
  const response = await fetch(filePath(similarCaseIndexId), { signal, cache: 'no-store' })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('案例目录读取失败')
  return SimilarCaseIndexSchema.parse(await response.json())
}

function readReferences(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function pathPoints(points: Point[]) {
  return points.map(([x, y]) => x + ',' + y).join(' ')
}

function shellPoints(shell: SimilarCaseShell) {
  return [
    ...shell.boundary,
    ...(shell.obstacles ?? []).flat(),
    ...(shell.openings ?? []).flatMap(({ a, b }) => [a, b]),
  ]
}

function frame(points: Point[]) {
  const b = bounds(points)
  const padding = Math.max(b.right - b.left, b.bottom - b.top) * 0.12
  return [
    b.left - padding,
    b.top - padding,
    b.right - b.left + 2 * padding,
    b.bottom - b.top + 2 * padding,
  ].join(' ')
}

function ShellPreview({
  shell,
  label,
  viewBox,
}: {
  shell: SimilarCaseShell
  label: string
  viewBox: string
}) {
  return (
    <svg role="img" aria-label={label} viewBox={viewBox}>
      <polygon className="similar-shell-outline" points={pathPoints(shell.boundary)} />
      {shell.obstacles?.map((obstacle, i) => (
        <polygon key={i} className="similar-shell-obstacle" points={pathPoints(obstacle)} />
      ))}
      {shell.openings?.map(({ a, b, kind }, i) => (
        <line
          key={i}
          className={'similar-shell-opening ' + kind}
          x1={a[0]}
          y1={a[1]}
          x2={b[0]}
          y2={b[1]}
        />
      ))}
    </svg>
  )
}

function CasePlanPreview({ item, open }: { item: SimilarCase; open: () => void }) {
  const [failed, setFailed] = useState(false)
  return (
    <button
      type="button"
      className="similar-case-preview"
      aria-label={'放大原始平面图 · ' + item.name}
      onClick={open}
    >
      {failed ? (
        <span>缩略图暂不可用，点击查看原图</span>
      ) : (
        <img
          src={filePath(item.plan.fileId) + '?w=480'}
          alt={item.name + '原始平面图'}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </button>
  )
}

function CaseDetails({
  match,
  scaled,
  saved,
  showPlan,
  toggle,
  close,
}: {
  match: CaseMatch
  scaled: boolean
  saved: boolean
  showPlan: boolean
  toggle: () => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [media, setMedia] = useState(() => (showPlan ? match.item.plan : null))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const current = dialog.current
    if (current && !current.open) current.showModal()
    return () => {
      if (current?.open) current.close()
    }
  }, [])

  const { item, query, example } = match
  const currentPoints = shellPoints(query.shell)
  const casePoints = shellPoints(example.shell)
  const commonFrame = scaled ? frame([...currentPoints, ...casePoints]) : null
  const selectMedia = (next: typeof media) => {
    setFailed(false)
    setMedia(next)
  }

  return (
    <dialog
      className="similar-case-dialog"
      ref={dialog}
      onCancel={close}
      aria-labelledby="similar-case-title"
    >
      <header>
        <div>
          <h2 id="similar-case-title">{item.name}</h2>
          <p className="hint">
            {SHOP_TYPE_LABELS[item.shopType]} · {item.si ?? 'SI 未核实'}
            {match.crossSi ? ' · 跨 SI 结构参考' : ''}
            {match.crossType ? ' · 跨铺位形态' : ''}
          </p>
        </div>
        <button type="button" onClick={close}>
          关闭
        </button>
      </header>
      <div className="similar-case-actions" role="group" aria-label="案例资料">
        <button type="button" aria-pressed={!media} onClick={() => selectMedia(null)}>
          {scaled ? '同尺度平面对比' : '轮廓对比'}
        </button>
        <button
          type="button"
          aria-pressed={media?.fileId === item.plan.fileId}
          onClick={() => selectMedia(item.plan)}
        >
          原始平面
        </button>
        {item.renders.map((render, index) => (
          <button
            key={render.fileId}
            type="button"
            aria-pressed={media?.fileId === render.fileId}
            onClick={() => selectMedia(render)}
          >
            {item.renders.length === 1 ? '效果图' : '效果图 ' + (index + 1)}
          </button>
        ))}
        <button type="button" className="similar-case-mark" aria-pressed={saved} onClick={toggle}>
          {saved ? '取消参考标记' : '标记为参考'}
        </button>
      </div>
      {media ? (
        <figure className="similar-case-media">
          {failed ? (
            <p role="status">这张图暂时无法读取。</p>
          ) : (
            <a href={filePath(media.fileId)} target="_blank" rel="noreferrer">
              <img
                key={media.fileId}
                src={filePath(media.fileId)}
                alt={media === item.plan ? '原始平面图' : '案例效果图'}
                onError={() => setFailed(true)}
              />
            </a>
          )}
          <figcaption>原图第 {media.page} 页</figcaption>
        </figure>
      ) : (
        <>
          <div className="similar-case-compare">
            <figure>
              <figcaption>当前空间{scaled && ' · ' + dimensions(query.size)}</figcaption>
              <ShellPreview
                shell={query.shell}
                label="当前空间轮廓"
                viewBox={commonFrame ?? frame(currentPoints)}
              />
            </figure>
            <figure>
              <figcaption>历史案例{scaled && ' · ' + dimensions(example.size)}</figcaption>
              <ShellPreview
                shell={example.shell}
                label="历史案例轮廓"
                viewBox={commonFrame ?? frame(casePoints)}
              />
            </figure>
          </div>
          <p className="hint similar-case-legend">
            <span>灰色填充为固定结构</span>
            <span>绿色为主入口</span>
            <span>蓝色为开放边</span>
          </p>
          <p>
            {describe(match, scaled)}
            {scaled &&
              ' · ' +
                fitText(match.obstacleFit, '固定结构') +
                ' · ' +
                fitText(match.openingFit, '入口与开放边')}
          </p>
          <p className="hint">
            {scaled
              ? '尺寸为轮廓外接长边 × 短边，面积按轮廓计算。'
              : '两图各自适配画幅，比例核准后可同尺度比较。'}
            {match.reflected && ' 历史案例已镜像对齐。'}
            {!item.renders.length && ' 暂无可对应的效果图。'}
          </p>
        </>
      )}
    </dialog>
  )
}

export function SimilarCasesPanel({
  projectId,
  projectName,
  query,
}: {
  projectId: string
  projectName: string
  query: ReturnType<typeof caseQuery>
}) {
  const key = 'store-design:similar-case-references:' + projectId
  const [references, setReferences] = useState(() => readReferences(key))
  const [savedLocally, setSavedLocally] = useState(true)
  const [broaden, setBroaden] = useState(false)
  const [selected, setSelected] = useState<{ caseId: string; showPlan: boolean } | null>(null)
  const index = useQuery({
    queryKey: ['similar-store-cases'],
    queryFn: ({ signal }) => loadIndex(signal),
    enabled: query !== null,
    staleTime: 60_000,
    retry: false,
  })
  const cases = useMemo(() => {
    const name = normalName(projectName)
    return prepareCases((index.data?.cases ?? []).filter((item) => normalName(item.name) !== name))
  }, [index.data, projectName])
  const matches = useMemo(
    () => (query ? rankCases(query, cases, broaden) : []),
    [query, cases, broaden],
  )
  const openMatch = matches.find(({ item }) => item.id === selected?.caseId)

  function toggle(id: string) {
    const next = references.includes(id)
      ? references.filter((entry) => entry !== id)
      : [...references, id]
    setReferences(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setSavedLocally(true)
    } catch {
      setSavedLocally(false)
    }
  }

  const saved = references.flatMap((id) => cases.find(({ item }) => item.id === id)?.item ?? [])

  return (
    <aside className="similar-cases" aria-label="相似案例">
      <h3>相似案例</h3>
      {!query ? (
        <p className="hint">闭合轮廓后自动查找。</p>
      ) : index.isError ? (
        <>
          <p role="status">案例目录读取失败。</p>
          <button type="button" onClick={() => void index.refetch()}>
            重试
          </button>
        </>
      ) : index.isPending ? (
        <p role="status" className="hint">
          正在读取案例库…
        </p>
      ) : !index.data?.cases.length ? (
        <>
          <p className="hint">此工作台尚未导入案例库。</p>
          <button type="button" onClick={() => void index.refetch()}>
            重新检查
          </button>
        </>
      ) : (
        <>
          <label className="similar-case-filter">
            <input
              type="checkbox"
              checked={broaden}
              onChange={(event) => {
                setSelected(null)
                setBroaden(event.target.checked)
              }}
            />
            包含其他铺位形态
          </label>
          {!query.scaled && <p className="hint">当前比例未校准，仅比较轮廓。</p>}
          {matches.length ? (
            <ul className="similar-case-list">
              {matches.map((match) => (
                <li key={match.item.id} className="similar-case-card">
                  <CasePlanPreview
                    key={match.item.plan.fileId}
                    item={match.item}
                    open={() => setSelected({ caseId: match.item.id, showPlan: true })}
                  />
                  <div className="similar-case-summary">
                    <strong>{match.item.name}</strong>
                    <span>
                      {SHOP_TYPE_LABELS[match.item.shopType]} · {match.item.si ?? 'SI 未核实'}
                      {match.crossSi ? ' · 跨 SI 结构参考' : ''}
                      {match.crossType ? ' · 跨铺位形态' : ''}
                      {references.includes(match.item.id) ? ' · 已标记' : ''}
                    </span>
                    {query.scaled && <span>{dimensions(match.example.size)}</span>}
                    <span>{describe(match, query.scaled)}</span>
                    {query.scaled && (
                      <span>
                        {fitText(match.obstacleFit, '固定结构')} ·{' '}
                        {fitText(match.openingFit, '开口')}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={
                        (query.scaled ? '同尺度对比 · ' : '轮廓对比 · ') + match.item.name
                      }
                      onClick={() => setSelected({ caseId: match.item.id, showPlan: false })}
                    >
                      {query.scaled ? '同尺度对比' : '轮廓对比'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">暂未找到足够相似的案例。</p>
          )}
        </>
      )}
      {saved.length > 0 && (
        <details className="similar-case-saved">
          <summary>已标记参考（{saved.length}）</summary>
          <ul>
            {saved.map((item: SimilarCase) => (
              <li key={item.id}>
                <a href={filePath(item.plan.fileId)} target="_blank" rel="noreferrer">
                  {item.name}
                </a>
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  aria-label={'取消参考标记 ' + item.name}
                >
                  移除
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!savedLocally && <p role="status">浏览器未能保存参考标记。</p>}
      {query && openMatch && selected && (
        <CaseDetails
          key={openMatch.item.id}
          match={openMatch}
          scaled={query.scaled}
          saved={references.includes(openMatch.item.id)}
          showPlan={selected.showPlan}
          toggle={() => toggle(openMatch.item.id)}
          close={() => setSelected(null)}
        />
      )}
    </aside>
  )
}
