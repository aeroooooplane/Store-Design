import {
  createContext,
  useCallback,
  useContext,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react'
import type { ReactNode, Ref } from 'react'
import {
  CeilingKindSchema,
  FACADE_KIND_LABELS,
  facadeKind,
  supportsFacade,
  FacadeConfigSchema,
  ceilingChoices,
  ceilingLabel,
  effectiveCeiling,
  facadeEdgeSize,
  facadePlacementError,
  facadeRun,
  facadeSpan,
  facadeWordmark,
  isStraightFacade,
  mToMm,
  mmToM,
  recommendedCeiling,
  reviewFacade,
  reviewFacadeConfig,
} from '@store/shared'
import type { Facade, FacadeKind, Market, Project, ShopType, SiStyle, Space } from '@store/shared'
import {
  HardscapeNumberField,
  HardscapePropertiesCard,
  HardscapeSection,
  HardscapeSelectField,
} from '../hardscape-properties/HardscapePropertiesCard.tsx'
import { initialFacade } from '../facade/facade-initial.ts'
import { FacadeStyleFields } from '../facade/FacadeFields.tsx'
import { ceilingModel } from '../viewer3d/ceiling-geometry.ts'
import type { HardscapeKind } from './PlanView.tsx'
import { useUpdateNodeSpace } from './api.ts'
import { useCeilingPreview } from './ceiling-preview.ts'

export type HardscapeHandle = { select: (kind: HardscapeKind) => void }

type Update = (change: (space: Space) => Space) => void
type HardscapeState = {
  selected: HardscapeKind | null
  preview: Space
  select: (kind: HardscapeKind) => void
  deselect: () => void
  card: ReactNode
}
const HardscapeContext = createContext<HardscapeState | null>(null)

export function useHardscapeEdit() {
  return useContext(HardscapeContext)
}

export function HardscapeEditProvider({
  project,
  nodeId,
  space,
  si,
  flush,
  onAdvancedFacade,
  controllerRef,
  children,
}: {
  project: Project
  nodeId: string
  space: Space
  si: SiStyle
  flush: () => Promise<boolean>
  onAdvancedFacade: () => void
  controllerRef?: Ref<HardscapeHandle>
  children: ReactNode
}) {
  const [selected, setSelected] = useState<HardscapeKind | null>(null)
  const [changes, setChanges] = useState<Space[]>([])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const updateNode = useUpdateNodeSpace(project.id, nodeId)
  const pending = changes.at(-1)
  const preview = pending ?? space
  const shop = space.shopType ?? project.shopType
  const select = useCallback(
    (kind: HardscapeKind) => {
      if (selected === kind || saving) return
      const facade =
        kind === 'facade' && !space.facade
          ? initialFacade(space, shop === 'island' ? 'island_hanging' : 'straight')
          : undefined
      setChanges(facade ? [{ ...space, facade }] : [])
      setSaveError(
        kind === 'facade' && !space.facade && !facade
          ? '当前轮廓无法自动定位门头，请核对空间或选择其他形态。'
          : '',
      )
      setSelected(kind)
    },
    [selected, saving, space, shop],
  )
  useImperativeHandle(controllerRef, () => ({ select }), [select])
  const deselect = () => {
    if (!selected || saving) return
    setChanges([])
    setSaveError('')
    setSelected(null)
  }
  const change: Update = (edit) => {
    setChanges((old) => {
      const previous = old.at(-1) ?? space
      const next = edit(previous)
      return previous === next ? old : [...old, next]
    })
    setSaveError('')
  }
  const validation = useMemo(
    () => (selected && pending ? validate(pending, selected, shop, si) : ''),
    [pending, selected, shop, si],
  )
  async function save() {
    if (!pending || validation || saving || !selected) return
    // An explicitly saved hardscape draft only replaces its own construction fields.
    const next = { ...space }
    if (selected === 'ceiling') {
      if (pending.ceiling) next.ceiling = pending.ceiling
      else delete next.ceiling
      if (pending.ceilingLayout) next.ceilingLayout = pending.ceilingLayout
      else delete next.ceilingLayout
    } else if (pending.facade) next.facade = pending.facade
    setSaving(true)
    setSaveError('')
    try {
      if (!(await flush())) throw new Error('请先保存当前排布，再保存硬装修改。')
      await updateNode.mutateAsync({ space: next, previousSpace: space })
      setChanges([])
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '保存失败，请重试。')
    } finally {
      setSaving(false)
    }
  }
  const card = selected && (
    <HardscapePropertiesCard
      kind={selected}
      dirty={!!pending}
      status={selected === 'facade' && !preview.facade ? '尚未设置' : undefined}
      busy={saving}
      canUndo={!!pending}
      error={saveError || validation}
      onSave={() => void save()}
      onUndo={() => setChanges((old) => old.slice(0, -1))}
      onDeselect={deselect}
    >
      {selected === 'ceiling' ? (
        <CeilingFields space={preview} shop={shop} si={si} change={change} />
      ) : (
        <FacadeFields
          space={preview}
          si={si}
          market={project.market}
          shop={shop}
          onKindChange={(kind) => {
            const facade = initialFacade(space, kind)
            if (!facade) {
              setSaveError('当前轮廓无法定位此门头形态，请核对空间。')
              return
            }
            change((current) => ({ ...current, facade }))
          }}
          change={change}
          onAdvanced={pending ? undefined : onAdvancedFacade}
        />
      )}
    </HardscapePropertiesCard>
  )
  return (
    <HardscapeContext.Provider value={{ selected, preview, select, deselect, card }}>
      {children}
    </HardscapeContext.Provider>
  )
}

export function usePlanHardscape(si: SiStyle) {
  const state = useHardscapeEdit()
  const showCeiling = useCeilingPreview()
  return state
    ? {
        ceiling: showCeiling || state.selected === 'ceiling',
        si,
        selected: state.selected,
        onSelect: state.select,
      }
    : undefined
}

function validate(space: Space, kind: HardscapeKind, shop: ShopType, si: SiStyle) {
  if (kind === 'ceiling') {
    if (space.ceilingLayout?.filmPanelCount && effectiveCeiling(space, shop, si) === 'film') {
      const panels = ceilingModel(space, shop, si).parts.filter((part) => part.finish === 'film')
      if (!panels.length) return '当前轮廓无法容纳所设软膜份数和灯槽，请减少份数。'
    }
    return ''
  }
  const facade = space.facade
  if (!facade || !FacadeConfigSchema.safeParse(facade).success) return '请填写有效的门头尺寸。'
  if (isStraightFacade(facade)) {
    const span = facadeRun(space.boundary, facade)
    if (span && facade.openingWidth > span.width + 0.001) return '入口净宽不能超过门头总宽。'
  }
  const faces = isStraightFacade(facade) ? [facade] : facade.kind === 'corner' ? facade.faces : []
  if (faces.some((face) => (face.logoHeight ?? 0) > face.fasciaHeight))
    return 'LOGO 高度不能超过门楣面高。'
  return facadePlacementError(space, facade) ?? ''
}

function CeilingFields({
  space,
  shop,
  si,
  change,
}: {
  space: Space
  shop: ShopType
  si: SiStyle
  change: Update
}) {
  const choices = ceilingChoices(shop)
  const layout = space.ceilingLayout
  return (
    <>
      <HardscapeSection title="做法">
        <HardscapeSelectField
          label="天花做法"
          value={space.ceiling ?? ''}
          onChange={(event) => {
            const parsed = CeilingKindSchema.safeParse(event.target.value)
            change((current) => {
              const next = { ...current }
              if (parsed.success && choices.includes(parsed.data)) next.ceiling = parsed.data
              else delete next.ceiling
              return next
            })
          }}
        >
          <option value="">自动 · {ceilingLabel(recommendedCeiling(space, shop, si), si)}</option>
          {choices.map((kind) => (
            <option key={kind} value={kind}>
              {ceilingLabel(kind, si)}
            </option>
          ))}
        </HardscapeSelectField>
      </HardscapeSection>
      {effectiveCeiling(space, shop, si) !== 'none' && (
        <HardscapeSection title="方向与分块">
          <HardscapeSelectField
            label="天花方向"
            value={layout?.direction ?? ''}
            onChange={(event) => {
              const value = event.target.value
              const direction =
                value === 'parallel' || value === 'perpendicular' ? value : undefined
              change((current) => ({ ...current, ceilingLayout: { ...layout, direction } }))
            }}
          >
            <option value="">默认</option>
            <option value="parallel">平行入口方向</option>
            <option value="perpendicular">垂直入口方向</option>
          </HardscapeSelectField>
          {effectiveCeiling(space, shop, si) === 'film' && (
            <HardscapeNumberField
              label="软膜份数"
              unit="份"
              value={layout?.filmPanelCount ?? null}
              placeholder="自动"
              min={1}
              max={100}
              step={1}
              allowEmpty
              onCommit={(value) => {
                const count = value ? Number(value) : undefined
                if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > 100))
                  return
                change((current) => ({
                  ...current,
                  ceilingLayout: { ...layout, filmPanelCount: count },
                }))
              }}
            />
          )}
        </HardscapeSection>
      )}
    </>
  )
}

function FacadeFields({
  space,
  si,
  market,
  shop,
  onKindChange,
  change,
  onAdvanced,
}: {
  space: Space
  si: SiStyle
  market: Market
  shop: ShopType
  onKindChange: (kind: FacadeKind) => void
  change: Update
  onAdvanced: (() => void) | undefined
}) {
  const [side, setSide] = useState<0 | 1>(0)
  const [positionError, setPositionError] = useState('')
  const facade = space.facade
  const kinds: FacadeKind[] = ['straight', 'corner', 'double', 'island_hanging']
  const picker = (
    <HardscapeSection title="形态">
      <HardscapeSelectField
        label="门头形态"
        value={facade ? facadeKind(facade) : ''}
        onChange={(event) => {
          const next = kinds.find((kind) => kind === event.target.value)
          if (next) onKindChange(next)
        }}
      >
        {!facade && <option value="">选择门头形态</option>}
        {kinds
          .filter((kind) => supportsFacade(shop, kind))
          .map((kind) => (
            <option key={kind} value={kind}>
              {FACADE_KIND_LABELS[kind]}
            </option>
          ))}
      </HardscapeSelectField>
    </HardscapeSection>
  )
  if (!facade) return picker
  const corner = 'kind' in facade && facade.kind === 'corner' ? facade : undefined
  const face = corner ? corner.faces[side] : isStraightFacade(facade) ? facade : undefined
  const span = face && facadeRun(space.boundary, face)
  const review = face && reviewFacade(space, face, si, market)
  const wordmark = facadeWordmark(market)
  const updateFace = (patch: Partial<Facade>) => {
    if (!face) return
    setPositionError('')
    change((current) => {
      const next = { ...face, ...patch }
      if (!corner) return { ...current, facade: next }
      const faces = [...corner.faces] as typeof corner.faces
      faces[side] = { ...faces[side], ...next }
      return { ...current, facade: { ...corner, faces } }
    })
  }
  const relocate = (edge: number, offset: number, width: number) => {
    const points = facadeSpan(space.boundary, edge, offset, width)
    if (points) updateFace({ a: [...points.a], b: [...points.b] })
    else setPositionError('门头起点和宽度必须落在同一条直边内。')
  }
  const dimension = (key: 'openingWidth' | 'clearHeight' | 'fasciaHeight', label: string) =>
    face && (
      <HardscapeNumberField
        label={label}
        value={mToMm(face[key])}
        step={1}
        onCommit={(value) => updateFace({ [key]: mmToM(Number(value)) })}
      />
    )
  return (
    <>
      {picker}
      <HardscapeSection title="定位">
        {corner && (
          <HardscapeSelectField
            label="门头立面"
            value={side}
            onChange={(e) => {
              setSide(e.target.value === '1' ? 1 : 0)
              setPositionError('')
            }}
          >
            <option value={0}>A 面</option>
            <option value={1}>B 面</option>
          </HardscapeSelectField>
        )}
        {span && (
          <>
            <HardscapeSelectField
              label="所在边"
              value={span.edge}
              onChange={(e) => {
                const edge = Number(e.target.value)
                const target = facadeEdgeSize(space, edge)
                const position = facadeSpan(space.boundary, edge, 0, target.length)
                if (position)
                  updateFace({
                    a: [...position.a],
                    b: [...position.b],
                    openingWidth: target.openingWidth,
                  })
              }}
            >
              {space.boundary.map((_, i) => (
                <option key={i} value={i}>
                  第 {i + 1} 边
                </option>
              ))}
            </HardscapeSelectField>
            <HardscapeNumberField
              label="沿边起点"
              step={1}
              value={mToMm(span.offset)}
              onCommit={(value) => relocate(span.edge, mmToM(Number(value)), span.width)}
            />
            <HardscapeNumberField
              label="门头总宽"
              step={1}
              value={mToMm(span.width)}
              onCommit={(value) => relocate(span.edge, span.offset, mmToM(Number(value)))}
            />
          </>
        )}
        {positionError && <p role="alert">{positionError}</p>}
      </HardscapeSection>
      {face && (
        <>
          <HardscapeSection title="尺寸">
            {dimension('openingWidth', '入口净宽')}
            {dimension('clearHeight', '通行净高')}
            {dimension('fasciaHeight', '门楣面高')}
          </HardscapeSection>
          {review && (
            <HardscapeSection title="字标">
              <HardscapeNumberField
                label="LOGO 高度"
                step={1}
                value={mToMm(review.logoHeight)}
                onCommit={(value) => updateFace({ logoHeight: mmToM(Number(value)) })}
              />
              <HardscapeNumberField
                label="LOGO 宽度"
                step={1}
                value={mToMm(review.logoWidth)}
                onCommit={(value) =>
                  updateFace({
                    logoHeight: mmToM((Number(value) * wordmark.height) / wordmark.width),
                  })
                }
              />
            </HardscapeSection>
          )}
          <HardscapeSection title="款式">
            <FacadeStyleFields si={si} settings={face} onChange={updateFace} />
          </HardscapeSection>
        </>
      )}
      {!face && (
        <HardscapeSection title="尺寸">
          {'kind' in facade && facade.kind !== 'corner' && (
            <HardscapeNumberField
              label={facade.kind === 'island_hanging' ? '框架面高' : '门楣面高'}
              step={1}
              value={mToMm(
                facade.kind === 'island_hanging' ? facade.beamHeight : facade.fasciaHeight,
              )}
              onCommit={(value) => {
                const h = mmToM(Number(value))
                const next =
                  facade.kind === 'island_hanging'
                    ? { ...facade, beamHeight: h }
                    : { ...facade, fasciaHeight: h }
                change((current) => ({ ...current, facade: next }))
              }}
            />
          )}
        </HardscapeSection>
      )}
      <p className="hint hardscape-facade-review">
        {reviewFacadeConfig(space, facade, si, market)?.issues.length
          ? '当前尺寸或款式含待复核项，请在完整设置查看。'
          : null}
      </p>
      <button type="button" onClick={onAdvanced} disabled={!onAdvanced}>
        更多门头设置
      </button>
    </>
  )
}
