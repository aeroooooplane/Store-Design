import { useEffect, useMemo, useRef, useState } from 'react'
import { validateSpace } from '@store/shared'
import type { SiStyle, Space, ShopType } from '@store/shared'
import { isBoldSite } from '../../../api/deployment.ts'
import { SimilarCasesPanel } from '../similar-cases/SimilarCasesPanel.tsx'
import type { TracePlanSource } from '../similar-cases/SimilarCasesPanel.tsx'
import { caseQuery } from '../similar-cases/matching.ts'
import outlineHtml from './outline-sketch.html?raw'
import { sketchToSpace, spaceToSketch } from './space-sketch.ts'
import type { SpaceSketch } from './space-sketch.ts'
import './space-capture.css'

interface SpaceCaptureEditorProps {
  shop: ShopType
  projectId: string
  projectName: string
  siStyle: SiStyle
  initial?: Space
  initialName?: string
  submitLabel?: string
  hideName?: boolean
  onSubmit: (space: Space, name: string) => Promise<void>
  onCancel?: (() => void) | undefined
}

type TracePlanMessage = { type: 'trace-plan' } & (
  | { status: string }
  | {
      image: Blob
      calibration: TracePlanSource['calibration']
      footprintSizeMm: TracePlanSource['footprintSizeMm']
    }
)

/** The sandboxed canvas only edits geometry. Validation and persistence belong to the workbench. */
export function SpaceCaptureEditor({
  shop,
  projectId,
  projectName,
  siStyle,
  initial,
  initialName,
  submitLabel,
  hideName = false,
  onSubmit,
  onCancel,
}: SpaceCaptureEditorProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const channel = useRef<MessagePort | null>(null)
  const tracePlan = useRef<TracePlanMessage | null>(null)
  const traceRequest = useRef<AbortController | null>(null)
  const [name, setName] = useState(initialName ?? (initial ? '空间 · v2' : '空间 A'))
  const [pending, setPending] = useState(false)
  const [draft, setDraft] = useState<Space | null>(initial ?? null)
  const query = useMemo(
    () => (!isBoldSite && draft ? caseQuery(draft, draft.shopType ?? shop, siStyle) : null),
    [draft, shop, siStyle],
  )
  const settings = useRef({ name, onSubmit })
  const source = useMemo(() => spaceToSketch(shop, initial), [shop, initial])
  useEffect(() => {
    settings.current = { name, onSubmit }
  }, [name, onSubmit])
  useEffect(() => {
    const root = document.documentElement
    const theme = new MutationObserver(() => {
      channel.current?.postMessage({
        type: 'interface-theme',
        dark: root.hasAttribute('data-workbench-dark'),
      })
    })
    theme.observe(root, { attributeFilter: ['data-workbench-dark'] })
    return () => {
      theme.disconnect()
      traceRequest.current?.abort()
      channel.current?.close()
    }
  }, [])

  async function loadTracePlan({ path, calibration, footprintSizeMm }: TracePlanSource) {
    traceRequest.current?.abort()
    const request = new AbortController()
    traceRequest.current = request
    function sendTracePlan(message: TracePlanMessage) {
      if (request.signal.aborted) return
      tracePlan.current = message
      channel.current?.postMessage(message)
    }

    sendTracePlan({ type: 'trace-plan', status: '正在加载描摹底图…' })
    try {
      // Fetch in the parent with its normal credentials and send only the image to the sandbox.
      const response = await fetch(path, { signal: request.signal })
      if (!response.ok) throw new Error('描摹图纸读取失败')
      sendTracePlan({
        type: 'trace-plan',
        image: await response.blob(),
        calibration,
        footprintSizeMm,
      })
    } catch {
      sendTracePlan({ type: 'trace-plan', status: '描摹底图加载失败，请重新点击图纸描摹。' })
    }
  }

  function sendResult(port: MessagePort, error?: string) {
    port.postMessage({ type: 'submission-finished', error })
  }

  function connect() {
    const targetWindow = frame.current?.contentWindow
    if (!targetWindow) return
    channel.current?.close()
    const { port1, port2 } = new MessageChannel()
    channel.current = port1
    let saving = false
    port1.onmessage = (event: MessageEvent<{ type: string; state: SpaceSketch }>) => {
      if (event.data?.type === 'preview' && !isBoldSite) {
        const sketch = event.data.state
        const parsed = sketch.closed ? sketchToSpace(sketch, initial, source.sketch.shop) : null
        setDraft(parsed?.success ? parsed.data : null)
        return
      }
      if (event.data?.type !== 'submit' || saving) return
      const { name, onSubmit } = settings.current
      if (!name.trim()) return sendResult(port1, '请填写空间名称')
      if (!event.data.state.closed) return sendResult(port1, '请先闭合轮廓')
      const parsed = sketchToSpace(event.data.state, initial, source.sketch.shop)
      if (!parsed.success) {
        return sendResult(port1, '无法保存，请检查轮廓、层高或开口数量')
      }
      const issue = validateSpace(parsed.data).find((i) => i.severity === 'error')
      if (issue) return sendResult(port1, issue.message)
      saving = true
      setPending(true)
      void onSubmit(parsed.data, name.trim())
        .then(
          () => sendResult(port1),
          () => sendResult(port1, '保存失败，请检查工作台提示后重试'),
        )
        .finally(() => {
          saving = false
          setPending(false)
        })
    }
    targetWindow.postMessage(
      {
        type: 'store-space-capture',
        dark: document.documentElement.hasAttribute('data-workbench-dark'),
        submitLabel,
        state: source.sketch,
        preserveOpenings: initial !== undefined,
        publishPreview: !isBoldSite,
        fixedObstacles: source.fixedObstacles.map(({ obstacle }) =>
          obstacle.polygon.map(([x, z]) => [x * 1000, z * 1000]),
        ),
      },
      '*',
      [port2],
    )
    if (tracePlan.current) port1.postMessage(tracePlan.current)
  }

  return (
    <section className="space-capture" aria-label="空间编辑">
      <div className="row">
        {!hideName && (
          <label className="field">
            空间名称
            <input
              maxLength={100}
              value={name}
              disabled={pending}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {onCancel && (
          <button type="button" disabled={pending} onClick={onCancel}>
            取消
          </button>
        )}
      </div>
      <div className="space-capture-case-layout">
        <div className={isBoldSite ? undefined : 'space-capture-case-content'}>
          <iframe
            ref={frame}
            title="空间画布"
            sandbox="allow-scripts"
            srcDoc={outlineHtml}
            onLoad={connect}
          />
          {!isBoldSite && (
            <SimilarCasesPanel
              key={projectId}
              projectId={projectId}
              projectName={projectName}
              query={query}
              onTracePlan={(source) => void loadTracePlan(source)}
            />
          )}
        </div>
      </div>
    </section>
  )
}
