import { innerPictureEdition } from '@store/shared'
import { useState } from 'react'
import type {
  DesignNode,
  DisplayEdits,
  NodeDisplayExportRequest,
  Project,
  Space,
} from '@store/shared'
import { DisplaySettings } from './DisplaySettings.tsx'
import './display-workspace.css'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { PptViewsSelect } from './PptViewsSelect.tsx'
import { usePptViews } from './pptViews.ts'
import { useQueryClient } from '@tanstack/react-query'
import { isFullWorkbench } from '../../api/deployment.ts'
import { useCameras, useRenders } from '../workbench/api.ts'
import { tableShots } from './table3d/shots.ts'
import { displayKeys } from './queries.ts'
import { SlotTable } from './SlotTable.tsx'
import {
  useDisplayRules,
  useExportNodeDisplay,
  useNodeDisplay,
  useSaveNodeDisplay,
} from './queries.ts'

interface DisplayPanelProps {
  project: Project
  node: DesignNode
  space: Space
  /** The clean plan drawn for the PPT (no legend numbers), with the area it shows. */
  exportPlan: () => Promise<NodeDisplayExportRequest>
  modelHost: HTMLElement | null
  selectedId?: string | null
  onSelect?: (id: string) => void
}

const sizeText = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`

/**
 * 展陈 tab of a render node: the island and side tables of the layout numbered by the guide,
 * an interactive table model in the main canvas, what each slot holds
 * (editable), and the PPT and checklist export.
 */
export function DisplayPanel({
  project,
  node,
  space,
  exportPlan,
  modelHost,
  selectedId,
  onSelect,
}: DisplayPanelProps) {
  const display = useNodeDisplay(node.id)
  const rules = useDisplayRules(display.data?.ruleVersion ?? undefined)
  const save = useSaveNodeDisplay(node.id)
  const exporting = useExportNodeDisplay(node.id)
  const client = useQueryClient()
  const cameras = useCameras(node.id, isFullWorkbench)
  const renders = useRenders(node.id)
  const [pptViews, setPptViews] = usePptViews()
  const [drawing, setDrawing] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const data = display.data
  if (display.error || rules.error) return <ErrorMessage error={display.error ?? rules.error} />
  if (!data || !rules.data) return <p className="notice">正在载入展陈方案…</p>
  if (!data.tables.length) {
    return <p className="notice">这个方案里没有中岛桌或带托盘的边桌，不需要展陈方案。</p>
  }

  const edit = (edits: DisplayEdits) => save.mutate(edits)
  // The PPT shows the renders: wait for them rather than print empty frames.
  const rendered = data.views.some((v) => v.imageUrl)

  async function makePpt() {
    if (!data || !rules.data) return
    setError(null)
    setDrawing(true)
    try {
      const plan = await exportPlan()
      // The server has no WebGL: the 3D views are drawn here and sent along.
      const tables3d =
        pptViews === 'plan'
          ? []
          : await tableShots(data.tables, {
              rules: rules.data.rules,
              photos: rules.data.photos,
              si: node.siStyle ?? project.siStyle,
              end: data.edits.landscapeEnd,
              innerVersion: innerPictureEdition(
                rules.data.rules,
                node.siStyle ?? project.siStyle,
                data.edits.moduleScheme,
              ),
            })
      const options = { ...plan, views: pptViews, tables3d }
      if (isFullWorkbench) {
        const { archiveDisplay } = await import('../workbench/boldsite-delivery.ts')
        await archiveDisplay(
          { project, node, space, cameras: cameras.data ?? [], images: renders.data?.images ?? [] },
          { data, rules: rules.data, options },
        )
        await client.invalidateQueries({ queryKey: displayKeys.node(node.id) })
      } else {
        setDrawing(false)
        await exporting.mutateAsync(options)
      }
    } catch (caught) {
      setError(caught)
    } finally {
      setDrawing(false)
    }
  }

  return (
    <div className="display-node-sidebar">
      <ErrorMessage error={error ?? save.error ?? exporting.error} />
      <DisplaySettings
        inferredOrientation={
          data.tables.find((t) => t.kind === 'island')?.orientation ?? 'portrait'
        }
        view={rules.data}
        edits={data.edits}
        onChange={edit}
        onVersion={(ruleVersion) => edit({ ...data.edits, ruleVersion })}
        disabled={save.isPending || exporting.isPending || drawing}
      />
      <SlotTable
        compact
        rules={rules.data.rules}
        photos={rules.data.photos}
        si={node.siStyle ?? project.siStyle}
        tables={data.tables}
        selectedId={selectedId}
        modelHost={modelHost}
        onSelect={onSelect}
        edits={data.edits}
        onChange={edit}
        disabled={save.isPending || drawing || exporting.isPending}
      />
      <section className="wb-card display-node-export" aria-label="展陈导出">
        <div className="display-card-head">
          <PptViewsSelect
            value={pptViews}
            onChange={setPptViews}
            disabled={drawing || exporting.isPending}
          />
          <button
            type="button"
            className="primary"
            onClick={() => void makePpt()}
            disabled={drawing || exporting.isPending || save.isPending || !rendered}
            title={rendered ? undefined : '渲染完成后才能生成'}
          >
            {drawing || exporting.isPending ? '正在生成…' : '生成 PPT'}
          </button>
        </div>
        {data.exports.length > 0 && (
          <div>
            <ol className="display-exports">
              {data.exports.map((e) => (
                <li key={e.createdAt}>
                  <span>
                    {new Date(e.createdAt).toLocaleString('zh-CN', { hour12: false })} ·{' '}
                    {e.ruleVersion}
                  </span>
                  <a className="button" href={e.pptx.url} download={e.pptx.name}>
                    下载 PPT
                  </a>
                  <a href={e.xlsx.url} download={e.xlsx.name}>
                    展陈清单（{sizeText(e.xlsx.bytes)}）
                  </a>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>
    </div>
  )
}
