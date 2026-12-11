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
  facadeOuterDepth,
  FacadeThicknessSchema,
  supportsFacade,
  ceilingChoices,
  ceilingLabel,
  effectiveCeiling,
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
import { useFacadeAutosave, useWorkbenchSaveBlocker } from './useFacadeAutosave.ts'
import type { FacadeEdit } from './useFacadeAutosave.ts'
import {
  linkedDoubleFascia,
  linkedDoubleOpening,
  linkedFacadeHeight,
} from './facade-quick-dimensions.ts'

export type HardscapeHandle = {
  select: (kind: HardscapeKind) => void
  waitForSave: () => Promise<boolean> | null
}

type Update = (change: (space: Space) => Space) => void
type HardscapeState = {
  selected: HardscapeKind | null
  preview: Space
  select: (kind: HardscapeKind) => void
  deselect: () => void
  card: ReactNode
  waitForFacade: HardscapeHandle['waitForSave']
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
  controllerRef,
  guardNavigation = false,
  children,
}: {
  project: Project
  nodeId: string
  space: Space
  si: SiStyle
  flush: () => Promise<boolean>
  controllerRef?: Ref<HardscapeHandle>
  guardNavigation?: boolean
  children: ReactNode
}) {
  const [selected, setSelected] = useState<HardscapeKind | null>(null)
  const [changes, setChanges] = useState<Space[]>([])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const updateNode = useUpdateNodeSpace(project.id, nodeId)
  const facade = useFacadeAutosave(project.id, nodeId, space, flush)
  const { open: openFacade, waitForSave } = facade
  const ceiling = changes.at(-1)
  const preview = selected === 'facade' ? facade.preview : (ceiling ?? space)
  const shop = space.shopType ?? project.shopType
  const select = useCallback(
    (kind: HardscapeKind) => {
      if (selected === kind || saving || waitForSave()) return
      setChanges([])
      setSaveError('')
      if (kind === 'facade') {
        const initial =
          space.facade ?? initialFacade(space, shop === 'island' ? 'island_hanging' : 'straight')
        openFacade(initial, !space.facade)
      }
      setSelected(kind)
    },
    [selected, saving, space, shop, openFacade, waitForSave],
  )
  useImperativeHandle(controllerRef, () => ({ select, waitForSave }), [select, waitForSave])
  const deselect = () => {
    if (!selected || saving || waitForSave()) return
    setChanges([])
    setSaveError('')
    setSelected(null)
  }
  const changeCeiling: Update = (edit) => {
    setChanges((old) => {
      const previous = old.at(-1) ?? space
      const next = edit(previous)
      return previous === next ? old : [...old, next]
    })
    setSaveError('')
  }
  const validation = useMemo(
    () => (ceiling ? validateCeiling(ceiling, shop, si) : ''),
    [ceiling, shop, si],
  )
  async function saveCeiling() {
    if (!ceiling || validation || saving) return
    const next = { ...space }
    if (ceiling.ceiling) next.ceiling = ceiling.ceiling
    else delete next.ceiling
    if (ceiling.ceilingLayout) next.ceilingLayout = ceiling.ceilingLayout
    else delete next.ceilingLayout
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
  const card =
    selected === 'ceiling' ? (
      <HardscapePropertiesCard
        kind="ceiling"
        dirty={!!ceiling}
        busy={saving}
        canUndo={!!ceiling}
        error={saveError || validation}
        onSave={() => void saveCeiling()}
        onUndo={() => setChanges((old) => old.slice(0, -1))}
        onDeselect={deselect}
      >
        <CeilingFields space={preview} shop={shop} si={si} change={changeCeiling} />
      </HardscapePropertiesCard>
    ) : selected === 'facade' ? (
      <HardscapePropertiesCard
        kind="facade"
        dirty={facade.pending}
        busy={facade.saving}
        status={
          facade.failed
            ? '保存失败'
            : facade.saving
              ? '自动保存中'
              : facade.provisional
                ? preview.facade
                  ? '预览 · 创建后自动保存'
                  : '尚未设置'
                : undefined
        }
        canUndo={facade.canUndo}
        error={facade.error}
        autoSave={{
          onCreate:
            facade.provisional && facade.valid && preview.facade ? facade.create : undefined,
          onRetry: facade.failed ? facade.retry : undefined,
        }}
        onUndo={facade.undo}
        onDeselect={deselect}
      >
        <FacadeFields
          space={preview}
          si={si}
          market={project.market}
          shop={shop}
          onKindChange={(kind) => {
            const initial = initialFacade(space, kind)
            if (initial) facade.change(() => initial)
            else facade.reject('当前轮廓无法定位此门头形态，请核对空间。')
          }}
          change={facade.change}
        />
      </HardscapePropertiesCard>
    ) : null
  return (
    <HardscapeContext.Provider
      value={{
        selected,
        preview,
        select,
        deselect,
        card,
        waitForFacade: waitForSave,
      }}
    >
      {guardNavigation && <FacadeNavigationGuard pending={facade.pending} wait={waitForSave} />}
      {children}
    </HardscapeContext.Provider>
  )
}

function FacadeNavigationGuard({
  pending,
  wait,
}: {
  pending: boolean
  wait: HardscapeHandle['waitForSave']
}) {
  const flush = useCallback(async () => (await wait()) !== false, [wait])
  useWorkbenchSaveBlocker(pending, flush)
  return null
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

function validateCeiling(space: Space, shop: ShopType, si: SiStyle) {
  if (space.ceilingLayout?.filmPanelCount && effectiveCeiling(space, shop, si) === 'film') {
    const panels = ceilingModel(space, shop, si).parts.filter((part) => part.finish === 'film')
    if (!panels.length) return '当前轮廓无法容纳所设软膜份数和灯槽，请减少份数。'
  }
  return ''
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
}: {
  space: Space
  si: SiStyle
  market: Market
  shop: ShopType
  onKindChange: (kind: FacadeKind) => void
  change: (edit: FacadeEdit) => void
}) {
  const [side, setSide] = useState<0 | 1>(0)
  const facade = space.facade
  const kinds: FacadeKind[] = ['straight', 'corner', 'double', 'island_hanging']
  const picker = (
    <HardscapeSection title="形态">
      <HardscapeSelectField
        label="门头形态"
        value={facade ? facadeKind(facade) : ''}
        onChange={(event) => {
          const next = kinds.find((kind) => kind === event.target.value)
          if (next) {
            setSide(0)
            onKindChange(next)
          }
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
  const review = face && reviewFacade(space, face, si, market)
  const wordmark = facadeWordmark(market)

  const updateFace = (edit: (face: Facade) => Partial<Facade>) => {
    change((current) => {
      if (!current) return current
      if (isStraightFacade(current)) return { ...current, ...edit(current) }
      if (current.kind !== 'corner') return current
      const faces = [...current.faces] as typeof current.faces
      faces[side] = { ...faces[side], ...edit(faces[side]) }
      return { ...current, faces }
    })
  }
  const number = (label: string, millimetres: number, commit: (mm: number) => void) => (
    <HardscapeNumberField
      key={corner ? side + label : label}
      label={label}
      value={millimetres}
      step={10}
      allowEmpty
      onCommit={(value) => commit(value === '' ? 0 : Number(value))}
    />
  )

  const thickness = (value: number | undefined) =>
    number('门头厚度', mToMm(facadeOuterDepth(value)), (mm) => {
      const parsed = FacadeThicknessSchema.safeParse(mmToM(mm))
      if (!parsed.success) {
        change(() => '门头厚度请输入 1–1000 mm。')
      } else if (face) {
        updateFace(() => ({ thickness: parsed.data }))
      } else {
        change((current) =>
          current && 'kind' in current && current.kind !== 'corner'
            ? { ...current, thickness: parsed.data }
            : current,
        )
      }
    })

  return (
    <>
      {picker}
      {face && (
        <>
          <HardscapeSection title="尺寸">
            {corner && (
              <HardscapeSelectField
                label="门头立面"
                value={side}
                onChange={(event) => setSide(event.target.value === '1' ? 1 : 0)}
              >
                <option value={0}>A 面</option>
                <option value={1}>B 面</option>
              </HardscapeSelectField>
            )}
            {number('入口净宽', mToMm(face.openingWidth), (width) =>
              updateFace(() => ({ openingWidth: mmToM(width) })),
            )}
            {number('通行净高', mToMm(face.clearHeight), (height) =>
              updateFace((current) => linkedFacadeHeight(current, 'clearHeight', height)),
            )}
            {number('门楣面高', mToMm(face.fasciaHeight), (height) =>
              updateFace((current) => linkedFacadeHeight(current, 'fasciaHeight', height)),
            )}
            {thickness(face.thickness)}
          </HardscapeSection>
          {review && (
            <HardscapeSection title="字标">
              {number('LOGO 高度', mToMm(review.logoHeight), (height) =>
                updateFace(() => ({ logoHeight: mmToM(height) })),
              )}
              {number('LOGO 宽度', mToMm(review.logoWidth), (width) =>
                updateFace(() => ({
                  logoHeight: mmToM((width * wordmark.height) / wordmark.width),
                })),
              )}
            </HardscapeSection>
          )}
          <HardscapeSection title="款式">
            <FacadeStyleFields
              si={si}
              settings={{ si1: face.si1, si2: face.si2 }}
              showGrade={false}
              onChange={(style) => updateFace(() => style)}
            />
          </HardscapeSection>
        </>
      )}
      {'kind' in facade && facade.kind === 'double' && (
        <>
          <HardscapeSection title="尺寸">
            {([0, 1] as const).map((slot) =>
              number(
                slot === 0 ? '入口 A 净高' : '入口 B 净高',
                mToMm(facade.openings[slot].clearHeight),
                (height) =>
                  change((current) =>
                    current && 'kind' in current && current.kind === 'double'
                      ? linkedDoubleOpening(current, slot, height)
                      : current,
                  ),
              ),
            )}
            {number('门楣面高', mToMm(facade.fasciaHeight), (height) => {
              change((current) =>
                current && 'kind' in current && current.kind === 'double'
                  ? (linkedDoubleFascia(current, height) ??
                    '门楣面高会压低另一入口的净高，请先调整该入口。')
                  : current,
              )
            })}
            {thickness(facade.thickness)}
          </HardscapeSection>
          <HardscapeSection title="款式">
            <FacadeStyleFields
              si={si}
              settings={{ si1: facade.si1, si2: facade.si2 }}
              showGrade={false}
              onChange={(style) =>
                change((current) =>
                  current && 'kind' in current && current.kind === 'double'
                    ? { ...current, ...style }
                    : current,
                )
              }
            />
          </HardscapeSection>
        </>
      )}
      {'kind' in facade && facade.kind === 'island_hanging' && (
        <HardscapeSection title="尺寸">
          {number('框架面高', mToMm(facade.beamHeight), (height) =>
            change((current) =>
              current && 'kind' in current && current.kind === 'island_hanging'
                ? { ...current, beamHeight: mmToM(height) }
                : current,
            ),
          )}
          {thickness(facade.thickness)}
        </HardscapeSection>
      )}
      <p className="hint hardscape-facade-review">
        {reviewFacadeConfig(space, facade, si, market)?.issues.length
          ? '当前尺寸或款式含待复核项。'
          : null}
      </p>
    </>
  )
}
