import { useRef, useState } from 'react'
import { PLAN_STRATEGY_LABELS, nextHistoryName, nextSpaceRevisionName } from '@store/shared'
import type {
  Asset,
  Demand,
  DesignNode,
  Layout,
  LayoutCandidate,
  LayoutCandidates,
  ShopType,
  SiStyle,
} from '@store/shared'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { useCreateNode, useGenerateLayouts } from './api.ts'
import { DemandEditor } from './DemandEditor.tsx'
import { PlanView } from './PlanView.tsx'

const RULE_LABELS: Record<string, string> = {
  clearance: '道具间距',
  aisle: '主通道',
  entranceBuffer: '入口缓冲',
}

function count(candidate: LayoutCandidate, fn: string): number {
  return candidate.layout.items.filter((i) => i.function === fn).length
}

interface PlanGenerationInput {
  projectId: string
  spaceNode: DesignNode & { space: NonNullable<DesignNode['space']> }
  shopType: ShopType
  siStyle: SiStyle
  /** Names already used under this space, so a new set gets numbered names. */
  existingNames: readonly string[]
  existingSpaceNames: readonly string[]
}

function layoutIdentity(layout: Layout) {
  const items = layout.items.map(({ id: _id, name: _name, ...item }) => JSON.stringify(item))
  const fixtures = (layout.fixtures ?? []).map(({ id: _id, ...fixture }) =>
    JSON.stringify({ ...fixture, rotation: fixture.rotation ?? 0 }),
  )
  return JSON.stringify([items.sort(), fixtures.sort()])
}

function distinctCandidates(result: LayoutCandidates): LayoutCandidates {
  const seen = new Set<string>()
  return {
    ...result,
    candidates: result.candidates.filter((candidate) => {
      const key = layoutIdentity(candidate.layout)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }),
  }
}

/** Generate temporary previews. Preserve a candidate only when a designer chooses it. */
export function usePlanGeneration({
  projectId,
  spaceNode,
  shopType,
  siStyle,
  existingNames,
  existingSpaceNames,
}: PlanGenerationInput) {
  const generate = useGenerateLayouts()
  const create = useCreateNode(projectId)
  const currentScope = JSON.stringify([projectId, spaceNode.id, spaceNode.space, shopType, siStyle])
  const [preview, setPreview] = useState<{ scope: string; result: LayoutCandidates } | null>(null)
  const [savingStrategy, setSavingStrategy] = useState<LayoutCandidate['strategy'] | null>(null)
  const selecting = useRef(false)
  const [dirtySpace, setDirtySpace] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<Error | null>(null)
  const dirty = dirtySpace === spaceNode.id
  const result = preview?.scope === currentScope ? preview.result : undefined

  async function saveDemand(demand: Demand) {
    const created = await create.mutateAsync({
      parentId: spaceNode.parentId,
      kind: 'space',
      name: nextSpaceRevisionName(spaceNode.name, existingSpaceNames),
      sourceNodeId: spaceNode.id,
      space: { ...spaceNode.space, demand },
    })
    setDirtySpace(null)
    return created.node.id
  }

  function choose(candidate: LayoutCandidate, onChosen: (id: string) => void) {
    if (!result?.candidates.includes(candidate) || selecting.current || create.isPending) return
    if (dirty) {
      setSaveError(new Error('请先保存清单或取消修改，再采用候选。'))
      return
    }

    selecting.current = true
    setSavingStrategy(candidate.strategy)
    setSaveError(null)
    const name = nextHistoryName('plan', existingNames, PLAN_STRATEGY_LABELS[candidate.strategy])
    create.mutate(
      {
        parentId: spaceNode.id,
        kind: 'plan',
        name,
        strategy: candidate.strategy,
        siStyle,
        layout: candidate.layout,
      },
      {
        onSuccess: ({ node }) => onChosen(node.id),
        onSettled: () => {
          selecting.current = false
          setSavingStrategy(null)
        },
      },
    )
  }

  return {
    spaceId: spaceNode.id,
    demand: spaceNode.space.demand,
    saveDemand,
    setDirty: (value: boolean) => {
      setDirtySpace(value ? spaceNode.id : null)
      setSaveError(null)
    },
    choose,
    run: () => {
      if (dirty) {
        setSaveError(new Error('请先保存清单或取消修改，再重新生成。'))
        return
      }
      if (generate.isPending || selecting.current || create.isPending) return
      setPreview(null)
      setSaveError(null)
      generate.mutate(
        { space: spaceNode.space, shopType, siStyle },
        {
          onSuccess: (response) =>
            setPreview({ scope: currentScope, result: distinctCandidates(response) }),
        },
      )
    },
    busy: generate.isPending || create.isPending,
    generating: generate.isPending,
    savingStrategy,
    savingDemand: create.isPending || generate.isPending,
    result,
    error: saveError ?? generate.error ?? create.error,
    label: result || existingNames.length ? '再生成一组方案' : '生成候选方案',
  }
}

export type PlanGeneration = ReturnType<typeof usePlanGeneration>

interface CandidateGalleryProps {
  generation: PlanGeneration
  shopType: ShopType
  siStyle: SiStyle
  assets: ReadonlyMap<string, Asset>
  onChosen: (nodeId: string) => void
}

/** The plans just generated, side by side, each with a button to open it. */
export function CandidateGallery({
  generation,
  shopType,
  siStyle,
  assets,
  onChosen,
}: CandidateGalleryProps) {
  const { result, savingStrategy } = generation
  return (
    <section className="candidates" aria-label="自动排布">
      <ErrorMessage error={generation.error} />
      <DemandEditor
        key={generation.spaceId}
        demand={generation.demand}
        busy={generation.savingDemand}
        onDirty={generation.setDirty}
        onSave={async (demand) => onChosen(await generation.saveDemand(demand))}
      />
      {!result && (
        <p className="hint">
          按 {siStyle} 选用模型。先比较候选，选中的方案才会保存。
          {generation.demand
            ? '按已保存清单排布，缺项会列明；占位不算真实模型。'
            : '通道与间距为设计指导值，放不下时逐级让步并在方案中说明。'}
        </p>
      )}
      {result && (
        <div className="candidate-grid">
          {result.candidates.map((candidate) => {
            const label = PLAN_STRATEGY_LABELS[candidate.strategy]
            const errors = candidate.issues.filter((i) => i.severity === 'error')
            const relaxations = candidate.layout.planning?.relaxations ?? []
            return (
              <article key={candidate.strategy} className="candidate">
                <h3>{label}</h3>
                <PlanView
                  space={result.space}
                  shopType={shopType}
                  layout={candidate.layout}
                  issues={candidate.issues}
                  assets={assets}
                  compact
                  title={`${label}方案平面`}
                />
                {candidate.layout.planning?.demand ? (
                  <details>
                    <summary>
                      逐项数量 · {candidate.layout.items.length}/
                      {candidate.layout.planning.requested}件
                    </summary>
                    <table>
                      <thead>
                        <tr>
                          <th>道具</th>
                          <th>需要</th>
                          <th>已放</th>
                          <th>其中占位</th>
                        </tr>
                      </thead>
                      <tbody>
                        {candidate.layout.planning.demand.map((row) => (
                          <tr key={row.id}>
                            <td>{row.label}</td>
                            <td>{row.required}</td>
                            <td>{row.placed}</td>
                            <td>{row.placeholders}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                ) : (
                  <p>
                    中岛桌 {count(candidate, 'island_table')} · 收银 {count(candidate, 'cashier')} ·
                    配件柜 {count(candidate, 'accessory_cabinet')}
                  </p>
                )}
                {result.space.demand && <p className="hint">{candidate.layout.planning?.note}</p>}
                {relaxations.length > 0 && (
                  <p className="hint">
                    已让步：
                    {relaxations
                      .map((r) => `${RULE_LABELS[r.rule] ?? r.rule} ${r.target}→${r.actual} m`)
                      .join('，')}
                  </p>
                )}
                {candidate.notes.map((note) => (
                  <p key={note} className="hint">
                    {note}
                  </p>
                ))}
                {errors.length > 0 && <p className="error">{errors.length} 个问题需要人工处理</p>}
                <button
                  type="button"
                  disabled={generation.busy}
                  onClick={() => generation.choose(candidate, onChosen)}
                >
                  {savingStrategy === candidate.strategy ? '正在保存…' : '保存并编辑'}
                </button>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
