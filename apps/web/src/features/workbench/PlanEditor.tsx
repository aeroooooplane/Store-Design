import { useHistoryReview } from './HistoryReview.tsx'
import { isBoldSite } from '../../api/deployment.ts'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import {
  checkAssetFit,
  fixtureOutline,
  fixtureOutlineProblem,
  fixtureSnapTargets,
  MIN_FIXTURE_M,
  roundM,
  snapFixtureVertex,
  WALL_ART_ID,
  fitBodyFootprints,
  resolveFacadeMounts,
  DEFAULT_WALL_BASE_FINISH,
  wallBaseFinishAppearance,
  snapRotation,
  spaceAncestor,
  stageOf,
  validateLayout,
} from '@store/shared'
import type {
  Asset,
  Camera,
  NodeCamera,
  DesignNode,
  Draft,
  LayoutItem,
  NodeSummary,
  ShopType,
  SiStyle,
  Space,
} from '@store/shared'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import type { Viewer3DHandle } from '../viewer3d/Viewer3D.tsx'
import type { ViewPose } from '../viewer3d/white-scene.ts'
import { useCreateNode } from './api.ts'
import { useAgentSelection } from '../agent/selection.ts'
import { CameraPanel } from './CameraPanel.tsx'
import { StagePanel } from './StagePanel.tsx'
import type { SiSwitch } from './si-switch.ts'
import { WorkbenchLayout } from './WorkbenchLayout.tsx'
import { useViewMemory } from './view-memory.ts'
import type { Market, Stage } from '@store/shared'
import { pickLed, ledFaces, MAX_LAYOUT_ITEMS } from '@store/shared'
import { nextItemId } from './editor-state.ts'
import { LedPanel } from './led/LedPanel.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import {
  catalogItem,
  editorReducer,
  initialEditorState,
  needsWallPlacement,
  placeCatalogItem,
} from './editor-state.ts'
import type { ModelPlacementClick } from './editor-state.ts'
import { PlanView } from './PlanView.tsx'
import { MiniPreviewCollapse, MiniPreviewRestore, useMiniPreview } from './MiniPreview.tsx'
import { WallBaseList } from './WallBaseList.tsx'
import { WallBasePropertiesCard } from './wall-base-polygon/WallBasePropertiesCard.tsx'
import type { WallBaseDimensions } from './wall-base-polygon/WallBasePropertiesCard.tsx'
import { useWallBaseOutline } from './wall-base-polygon/useWallBaseOutline.ts'
import { useHardscapeEdit, usePlanHardscape } from './hardscape-edit.tsx'
import { useWorkbenchSaveBlocker } from './useFacadeAutosave.ts'
import { EditorToolbar } from './plan-editor/EditorToolbar.tsx'
import { EMPTY_LAYOUT } from './plan-editor/empty-layout.ts'
import { floorPlacementProblem, nearbyFurniture } from './plan-editor/floor-placement.ts'
import { IssuesPanel } from './plan-editor/IssuesPanel.tsx'
import { PropertiesPanel } from './plan-editor/PropertiesPanel.tsx'
import { useDraftAutosave } from './plan-editor/useDraftAutosave.ts'
import { useSpacingPreference } from './plan-editor/useSpacingPreference.ts'
import { useEditorKeys } from './plan-editor/useEditorKeys.ts'
import { useNodeActions } from './plan-editor/useNodeActions.ts'
import { toWorld, usePlanDrag } from './plan-editor/usePlanDrag.ts'
import { useEditorShortcuts } from './plan-editor/useEditorShortcuts.ts'

// Three.js is only downloaded when a 3D view is first opened.
const Viewer3D = lazy(() =>
  import('../viewer3d/Viewer3D.tsx').then((module) => ({ default: module.Viewer3D })),
)

const STAGE_TITLES: Record<Stage, string> = {
  space: '空间阶段 · 隔板编辑',
  plan: '方案阶段',
  render: '渲染阶段',
}

interface PlanEditorProps {
  historical?: boolean
  projectId: string
  baseNode: DesignNode
  space: Space
  shopType: ShopType
  /** Project card and history tree for the left column. */
  left: ReactNode
  /** The project's history, to place copies next to their original. */
  nodes: NodeSummary[]
  /** The step's own SI style: its furniture is offered in the model picker. */
  siStyle: SiStyle
  /** The project's, for steps saved before nodes kept their style. */
  projectSi: SiStyle
  /** The project's market (LOGO versions in 3D). */
  market?: Market | undefined
  /** The node's autosaved working layout. */
  draft: Draft | null
  assets: Asset[]
  onNodeCreated: (nodeId: string) => void
  onSpaceCopied?: ((nodeId: string) => void) | undefined
  onEditSpace?: (() => void) | undefined
  editSpaceDisabled?: boolean | undefined
  onSpaceSiSwitched?: ((nodeId: string) => void) | undefined
  onRegisterSave: (save: (() => Promise<boolean>) | null) => void
  /** Lets the SI switch on the project card swap the props of this step. */
  onRegisterSiSwitch?: (swap: SiSwitch | null) => void
}

/**
 * Edits one layout in plan or 3D. Changes are automatically saved on the current node.
 */
export function PlanEditor({
  historical = false,
  projectId,
  baseNode,
  space,
  shopType,
  left,
  nodes,
  siStyle,
  projectSi,
  market,
  draft,
  assets,
  onNodeCreated,
  onSpaceCopied,
  onEditSpace,
  editSpaceDisabled,
  onSpaceSiSwitched,
  onRegisterSave,
  onRegisterSiSwitch,
}: PlanEditorProps) {
  const create = useCreateNode(projectId)
  const hardscape = useHardscapeEdit()
  const planHardscape = usePlanHardscape(siStyle)
  const startLayout = draft?.layout ?? baseNode.layout ?? EMPTY_LAYOUT
  // Props placed before their model's body was corrected (开箱桌 sized with their stools) open at
  // the body's size; the change is saved with the next edit.
  const [state, dispatch] = useReducer(editorReducer, startLayout, (layout) =>
    initialEditorState(
      resolveFacadeMounts(fitBodyFootprints(layout, new Map(assets.map((a) => [a.id, a]))), space),
    ),
  )
  useEffect(() => {
    dispatch({ type: 'resolveFacadeMounts', space })
  }, [space, state.layout])
  // The design assistant sees what is selected on the plan.
  const setAgentSelection = useAgentSelection().set
  useEffect(() => {
    setAgentSelection(state.selectedId ? [state.selectedId] : [])
  }, [state.selectedId, setAgentSelection])
  const viewerRef = useRef<Viewer3DHandle>(null)
  const stage = stageOf(baseNode.kind)
  const canEditModels = stage === 'plan'
  // The same space keeps its 3D view and plan/3D choice from step to step.
  const memory = useViewMemory(spaceAncestor(nodes, baseNode.id))
  const remembered = useRef(memory.get())
  const [view, setView] = useState<'plan' | '3d'>(
    () => remembered.current.view[stage] ?? (stage === 'plan' && !historical ? '3d' : 'plan'),
  )
  // 显示间距: on by default; the choice carries over from step to step (10-16).
  const [showSpacing, setShowSpacing] = useSpacingPreference()
  // 画空心隔板: the next drag on the plan draws a partition.
  const [drawingFixture, setDrawingFixture] = useState(false)
  const [placement, setPlacement] = useState<{ item: LayoutItem; error?: string } | null>(null)
  const [copiedFurniture, setCopiedFurniture] = useState<LayoutItem | null>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  // The 3D view is always mounted: it is the mini view while the plan is the main one.
  const [viewerReady, setViewerReady] = useState(false)
  const pendingCamera = useRef<Camera | null>(null)
  const onViewerReady = useCallback(() => {
    setViewerReady(true)
    // The viewer applies its initial room and camera in the remaining mount effects.
    queueMicrotask(() => {
      if (!viewerRef.current || !pendingCamera.current) return
      viewerRef.current.showView(pendingCamera.current)
      pendingCamera.current = null
    })
  }, [])
  const memoryRef = useRef(memory)
  memoryRef.current = memory
  const rememberPose = useCallback((pose: ViewPose) => memoryRef.current.update({ pose }), [])

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])
  const issues = useMemo(
    () => [
      ...checkAssetFit(state.layout, assetMap),
      ...validateLayout(space, state.layout, assetMap),
    ],
    [state.layout, space, assetMap],
  )
  const errors = issues.filter((i) => i.severity === 'error')
  const flaggedIds = useMemo(
    () => new Set(issues.filter((i) => i.severity === 'error').flatMap((i) => i.itemIds ?? [])),
    [issues],
  )
  const select = useCallback((id: string | null) => dispatch({ type: 'select', id }), [])
  const itemsRef = useRef(state.layout.items)
  itemsRef.current = state.layout.items
  /** The model's native front for an item id. */
  const frontOf = useCallback(
    (id: string) => {
      const assetId = itemsRef.current.find((i) => i.id === id)?.assetId
      return (assetId ? assetMap.get(assetId)?.front : null) ?? null
    },
    [assetMap],
  )
  // 3D drags: one undo step per drag, magnetic snapping unless Alt is held.
  const move = useCallback(
    (id: string, cx: number, cz: number, gesture: { group: string; snap: boolean }) => {
      const assetId = itemsRef.current.find((item) => item.id === id)?.assetId
      dispatch({
        type: 'move',
        id,
        cx,
        cz,
        group: gesture.group,
        snapTo: gesture.snap ? space : null,
        dragBoundary: space.boundary,
        front: frontOf(id),
        asset: assetId ? assetMap.get(assetId) : undefined,
      })
    },
    [space, frontOf, assetMap],
  )
  // 3D corner drags of a LOGO: one undo step per drag, the scale and place worked out there.
  const resize = useCallback(
    (
      id: string,
      placement: {
        scale: number
        cx: number
        cz: number
        elevation: number
        size?: { w: number; h: number }
      },
      gesture: { group: string },
    ) => {
      const assetId = itemsRef.current.find((i) => i.id === id)?.assetId
      const asset = assetId ? assetMap.get(assetId) : undefined
      if (!asset) return
      if (asset.id === WALL_ART_ID && placement.size) {
        dispatch({
          type: 'resizeWallArt',
          id,
          width: placement.size.w,
          height: placement.size.h,
          at: placement,
          space,
          group: gesture.group,
        })
        return
      }
      dispatch({
        type: 'scale',
        id,
        asset,
        scale: placement.scale,
        at: placement,
        space,
        front: asset.front,
        group: gesture.group,
      })
    },
    [assetMap, space],
  )
  // 3D ring turns: the same snapping as the plan handle (walls, then 15° steps; Alt frees it).
  const rotate = useCallback(
    (id: string, rotation: number, gesture: { group: string; snap: boolean }) => {
      const item = itemsRef.current.find((i) => i.id === id)
      if (!item) return
      const snapped = snapRotation(rotation, item, space, !gesture.snap)
      dispatch({ type: 'turn', id, rotation: snapped.rotation, group: gesture.group })
    },
    [space],
  )
  const selected = canEditModels
    ? (state.layout.items.find((i) => i.id === state.selectedId) ?? null)
    : null

  // Fetch the 3D code while the user is still on the plan, so switching to 3D is quick.
  useEffect(() => {
    if (!('requestIdleCallback' in window)) return
    const id = window.requestIdleCallback(() => void import('../viewer3d/Viewer3D.tsx'))
    return () => window.cancelIdleCallback(id)
  }, [])

  const { saveState, saveError, hasUnsaved, flush, reloadDraft } = useDraftAutosave({
    projectId,
    baseNode,
    draft,
    state,
    dispatch,
  })
  const review = useHistoryReview(
    historical && canEditModels && !isBoldSite,
    projectId,
    baseNode.id,
    baseNode.layout ?? EMPTY_LAYOUT,
    state.layout,
    flush,
    view === 'plan',
  )
  const waitForFacade = hardscape?.waitForFacade
  const flushOnLeave = useCallback(
    async () => (await waitForFacade?.()) !== false && (await flush()),
    [flush, waitForFacade],
  )
  useWorkbenchSaveBlocker(() => hasUnsaved() || !!waitForFacade?.(), flushOnLeave)
  useEffect(() => {
    onRegisterSave(flush)
    return () => onRegisterSave(null)
  }, [flush, onRegisterSave])
  const {
    copyNode,
    advance,
    busy,
    error: actionError,
  } = useNodeActions({
    space,
    baseNode,
    nodes,
    stage,
    layout: state.layout,
    assetMap,
    siStyle,
    projectSi,
    create,
    flush: flushOnLeave,
    onNodeCreated,
    onSpaceCopied,
    onSpaceSiSwitched,
    onRegisterSiSwitch,
  })
  const {
    svgRef,
    onItemPointerDown,
    onFixturePointerDown,
    onFixtureResize,
    onFixtureRotate,
    onResizeHandlePointerDown,
    onRotateHandlePointerDown,
    onDrawPointerDown,
    onPointerMove,
    endDrag,
    fixturePreview,
    guide: rotationGuide,
  } = usePlanDrag(
    space,
    shopType,
    state.layout,
    dispatch,
    (item) => frontOf(item.id),
    drawingFixture,
    () => setDrawingFixture(false),
    (item) => (item.assetId ? assetMap.get(item.assetId) : undefined),
  )
  const selectedFixture = state.layout.fixtures?.find((f) => f.id === state.selectedId) ?? null
  const [fixtureProblem, setFixtureProblem] = useState<{ id: string; message: string } | null>(null)
  const outline = useWallBaseOutline({
    fixture: selectedFixture,
    onStartPlan: () => {
      cancelFixtureDrawing()
      setPlacement(null)
      switchView('plan')
      canvasRef.current?.focus({ preventScroll: true })
    },
    onApply: (id, edit) => {
      setFixtureProblem(null)
      dispatch({ type: 'editFixtureOutline', id, edit })
    },
    snapPoint: (point, id) =>
      snapFixtureVertex(
        point,
        fixtureSnapTargets(
          space,
          shopType,
          state.layout.items,
          state.layout.fixtures?.filter((fixture) => fixture.id !== id) ?? [],
          true,
        ),
      ),
  })
  const { onKeyDown, rotateSelected } = useEditorKeys(selected, assetMap, dispatch)

  function cancelFixtureDrawing() {
    endDrag()
    setDrawingFixture(false)
  }

  function patchFixture(patch: Partial<WallBaseDimensions>) {
    if (!selectedFixture) return
    const next = { ...selectedFixture, ...patch }
    if (selectedFixture.outline) {
      if (patch.w !== undefined) next.w = roundM(Math.max(MIN_FIXTURE_M, patch.w))
      if (patch.d !== undefined) next.d = roundM(Math.max(MIN_FIXTURE_M, patch.d))
      const message = fixtureOutlineProblem(fixtureOutline(next))
      if (message) {
        setFixtureProblem({ id: selectedFixture.id, message })
        return
      }
    }
    setFixtureProblem(null)
    dispatch({ type: 'updateFixture', id: selectedFixture.id, patch, group: null })
  }

  function preparePlacement(item: LayoutItem) {
    outline.close()
    cancelFixtureDrawing()
    setPlacement({ item })
    canvasRef.current?.focus({ preventScroll: true })
  }

  function addAsset(asset: Asset) {
    preparePlacement(catalogItem(state.layout, asset, 0, 0, market))
  }

  const placementAsset = placement?.item.assetId ? assetMap.get(placement.item.assetId) : undefined
  const placementOnWall =
    placement &&
    (placement.item.id === 'led-pending' || needsWallPlacement(placement.item, placementAsset))
  const placementOnFacade =
    placementOnWall && space.facade && placement?.item.function === 'signage'

  function placeModel(click: ModelPlacementClick | null) {
    if (!placement) return
    if (placement.item.id === 'led-pending' || placement.item.led) {
      const full = state.layout.items.length >= MAX_LAYOUT_ITEMS
      const item =
        click &&
        !full &&
        pickLed(
          ledFaces(space, state.layout.fixtures ?? [], shopType, state.layout),
          nextItemId(state.layout, 'screen'),
          click,
          placement.item,
        )
      if (!item) {
        setPlacement({
          item: placement.item,
          error: full ? '已达到道具数量上限' : '请选择可内嵌 100 mm 的实墙或墙面基层。',
        })
        return
      }
      dispatch({ type: 'putLed', item })
      setPlacement(null)
      return
    }
    const error = placementOnWall
      ? placementOnFacade
        ? '请选择能放下该 LOGO 的门头、墙面或空心隔板。'
        : '请选择能放下该模型的墙面或空心隔板。'
      : '请在门店地面上选择位置。'
    const item =
      click && placeCatalogItem(placement.item, state.layout, space, click, placementAsset)
    if (!item) {
      setPlacement({ item: placement.item, error })
      return
    }
    const problem = floorPlacementProblem(state.layout, space, item, 'point', placementAsset)
    if (problem) {
      setPlacement({ item: placement.item, error: problem })
      return
    }
    dispatch({ type: 'placeFurniture', item, space, asset: placementAsset })
    setPlacement(null)
  }

  function pasteFurniture(item: LayoutItem) {
    const copy = { ...item, locked: false }
    const asset = item.assetId ? assetMap.get(item.assetId) : undefined
    if (needsWallPlacement(copy, asset)) {
      preparePlacement(copy)
      return
    }
    const nearby = nearbyFurniture(state.layout, space, copy, asset)
    if (nearby) {
      dispatch({ type: 'placeFurniture', item: nearby, space, asset })
      canvasRef.current?.focus({ preventScroll: true })
    } else preparePlacement(copy)
  }

  const furnitureKeysActive = canEditModels && !placement && !drawingFixture
  const selection = furnitureKeysActive && selected && !selected.locked ? selected : null
  const duplicateFurniture = selection ? () => pasteFurniture(selection) : undefined
  useEditorShortcuts(dispatch, {
    copy: selection ? () => setCopiedFurniture({ ...selection }) : undefined,
    paste:
      furnitureKeysActive && copiedFurniture ? () => pasteFurniture(copiedFurniture) : undefined,
    duplicate: duplicateFurniture,
  })

  function switchView(next: 'plan' | '3d') {
    if (next === '3d') {
      outline.close()
      cancelFixtureDrawing()
    }
    setView(next)
    memory.update({ view: { [stage]: next } })
  }

  function toggleFixtureDrawing() {
    if (drawingFixture) return cancelFixtureDrawing()
    outline.close()
    switchView('plan')
    setPlacement(null)
    setDrawingFixture(true)
    canvasRef.current?.focus({ preventScroll: true })
  }

  function showCamera(camera: NodeCamera) {
    switchView('3d')
    if (viewerRef.current) viewerRef.current.showView(camera.camera)
    else pendingCamera.current = camera.camera
  }

  const miniPreview = useMiniPreview()
  const planMain = view === 'plan'
  return (
    <WorkbenchLayout
      left={left}
      spaceFixtures={
        <section className="space-info-card" aria-label="墙面基层">
          <header className="space-info-heading">
            <h3>
              墙面基层 <small>{state.layout.fixtures?.length ?? 0} 件</small>
            </h3>
            <button
              type="button"
              aria-pressed={drawingFixture}
              className="fixture-draw-button"
              onClick={toggleFixtureDrawing}
            >
              修改墙面
            </button>
          </header>
          {state.layout.fixtures?.length ? (
            <WallBaseList
              walls={state.layout.fixtures}
              selectedId={selectedFixture?.id}
              defaultFinish={DEFAULT_WALL_BASE_FINISH}
              finishes={[
                {
                  value: 'matte_white_gypsum',
                  name: '白色磨砂石膏板',
                  color: wallBaseFinishAppearance(siStyle, 'matte_white_gypsum').color,
                },
                {
                  value: 'si_aluminum',
                  name: `${siStyle} ${siStyle === 'SI1.0' ? '灰色' : '黑色'}铝塑板`,
                  color: wallBaseFinishAppearance(siStyle, 'si_aluminum').color,
                },
              ]}
              onSelect={(id) => {
                if (id !== selectedFixture?.id) outline.close()
                hardscape?.deselect()
                select(id)
                canvasRef.current?.focus({ preventScroll: true })
              }}
              onFinishChange={(id, finish) => dispatch({ type: 'setFixtureFinish', id, finish })}
            />
          ) : (
            <p className="hint">暂无墙面基层</p>
          )}
        </section>
      }
      models={
        canEditModels && (
          <ModelPicker
            assets={assets}
            siStyle={siStyle}
            market={market}
            onPick={addAsset}
            onLed={() =>
              preparePlacement({
                id: 'led-pending',
                name: 'LED 屏',
                function: 'screen',
                assetId: null,
                mount: 'embedded',
                w: 2.24,
                h: 1.28,
                d: 0.1,
                cx: 0,
                cz: 0,
                rotation: 0,
                locked: false,
                placeholder: false,
              })
            }
            isPointPlaced={() => true}
            pendingAssetId={placement?.item.assetId}
          />
        )
      }
      defaultTab={canEditModels ? 'models' : 'history'}
      cameras={
        canEditModels && (
          <CameraPanel
            nodeId={baseNode.id}
            viewer={viewerRef}
            viewerReady={viewerReady}
            layout={state.layout}
            onShow={showCamera}
            canCapture={!planMain}
            onOpenViewer={() => switchView('3d')}
          />
        )
      }
      center={
        <section className="plan-editor wb-card" aria-label="平面编辑">
          <h2 className="node-heading">
            {baseNode.name}
            {review.controls}
          </h2>
          {review.panel}
          <EditorToolbar
            view={view}
            onSwitchView={switchView}
            canUndo={state.past.length > 0}
            canRedo={state.future.length > 0}
            dispatch={dispatch}
            saveState={saveState}
            spacing={showSpacing}
            onToggleSpacing={() => setShowSpacing(!showSpacing)}
            drawingFixture={drawingFixture}
            onToggleDrawFixture={toggleFixtureDrawing}
            onEditSpace={onEditSpace}
            editSpaceDisabled={editSpaceDisabled}
          />

          {saveState === 'conflict' && (
            <div className="error" role="alert">
              当前节点已在其他窗口修改，本窗口已停止自动保存。
              <button type="button" onClick={() => void reloadDraft()}>
                载入最新保存的内容（放弃本窗口未保存的修改）
              </button>
            </div>
          )}
          {saveError !== null && <ErrorMessage error={saveError} />}
          {saveState === 'error' && hasUnsaved() && (
            <button type="button" onClick={() => void flush()}>
              重试保存
            </button>
          )}

          <div
            className="plan-canvas"
            ref={canvasRef}
            tabIndex={0}
            aria-label={
              planMain
                ? canEditModels
                  ? '平面画布：滚轮缩放，右键拖动平移，双击空白处居中，方向键微调，R 旋转，Delete 删除'
                  : '平面画布：右键拖动平移，绘制和调整隔板，R 旋转，Delete 删除选中的隔板'
                : canEditModels
                  ? '三维视图：拖动道具在地面移动，拖动空白处旋转视角，滚轮缩放'
                  : '三维视图：拖动旋转视角，滚轮缩放'
            }
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={(event) => {
              if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing)
                return
              if (placement) {
                if (event.key === 'Escape') setPlacement(null)
                return
              }
              if (planMain && !drawingFixture && outline.editingId) {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  outline.close()
                  if (selectedFixture?.outline) select(null)
                } else if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault()
                  outline.editor.onRemove()
                }
                return
              }
              if (event.key === 'Escape' && (drawingFixture || fixturePreview))
                cancelFixtureDrawing()
              else if (selectedFixture && (event.key === 'Delete' || event.key === 'Backspace'))
                dispatch({ type: 'remove', id: selectedFixture.id })
              else if (
                planMain &&
                selectedFixture &&
                !drawingFixture &&
                !fixturePreview &&
                event.key.toLowerCase() === 'r'
              ) {
                event.preventDefault()
                dispatch({
                  type: 'turnFixture',
                  id: selectedFixture.id,
                  rotation: (selectedFixture.rotation ?? 0) + (event.shiftKey ? -90 : 90),
                })
              } else onKeyDown(event)
            }}
          >
            {drawingFixture && (
              <div className="toolbar notice placement-controls">
                <p className="hint" role="status">
                  从一个角拖到对角。按住 Alt 可关闭吸附。
                </p>
                <button type="button" onClick={cancelFixtureDrawing}>
                  取消（Esc）
                </button>
              </div>
            )}
            {placement && (
              <div className="toolbar notice placement-controls">
                <p className="hint" role="status">
                  {placement.error ??
                    (placementOnWall
                      ? `点击墙面、墙面基层${placementOnFacade ? '或门头' : ''}放置「${placement.item.name}」。`
                      : `在画布上点击放置「${placement.item.name}」。`)}
                </p>
                <button type="button" onClick={() => setPlacement(null)}>
                  取消放置
                </button>
              </div>
            )}
            <div
              className={
                planMain
                  ? `view-mini mini-preview${miniPreview.collapsed ? ' is-collapsed' : ''}`
                  : 'view-main'
              }
              inert={planMain && miniPreview.collapsed}
              aria-hidden={planMain && miniPreview.collapsed ? true : undefined}
            >
              <Suspense fallback={<p className="notice">正在载入三维…</p>}>
                <Viewer3D
                  ref={viewerRef}
                  space={space}
                  previewSpace={hardscape?.preview}
                  shopType={shopType}
                  layout={state.layout}
                  assets={assetMap}
                  placementAsset={!planMain && !placementOnWall ? placementAsset : undefined}
                  selectedId={state.selectedId}
                  flaggedIds={flaggedIds}
                  onSelect={(id) => {
                    outline.close()
                    if (id) hardscape?.deselect()
                    select(canEditModels ? id : null)
                  }}
                  onSelectFixture={
                    !planMain && !drawingFixture && !placement
                      ? (id) => {
                          outline.close()
                          hardscape?.deselect()
                          select(id)
                        }
                      : undefined
                  }
                  onSelectFacade={
                    !planMain && !drawingFixture && !placement && hardscape
                      ? () => {
                          select(null)
                          hardscape.select('facade')
                        }
                      : undefined
                  }
                  onSelectCeiling={
                    !planMain && !drawingFixture && !placement && hardscape
                      ? () => {
                          select(null)
                          hardscape.select('ceiling')
                        }
                      : undefined
                  }
                  onMove={canEditModels ? move : undefined}
                  onResize={canEditModels ? resize : undefined}
                  onRotate={canEditModels ? rotate : undefined}
                  onWallPlace={!planMain && placementOnWall ? placeModel : undefined}
                  onFloorPlace={
                    !planMain && placement && !placementOnWall
                      ? (point, gesture) =>
                          placeModel(point && { point, snap: gesture?.snap ?? true })
                      : undefined
                  }
                  onReady={onViewerReady}
                  look="material"
                  facadeControls={!planMain}
                  siStyle={siStyle}
                  market={market}
                  initialView={remembered.current.pose}
                  onViewChange={rememberPose}
                  title={`${baseNode.name} 三维效果`}
                />
              </Suspense>
              {planMain && (
                <button
                  type="button"
                  className="view-switch"
                  aria-label="切换到三维"
                  title="点击切换到三维"
                  onClick={() => switchView('3d')}
                />
              )}
              {planMain && <MiniPreviewCollapse preview={miniPreview} />}
            </div>
            <div
              className={
                planMain
                  ? 'view-main'
                  : `view-mini mini-preview${miniPreview.collapsed ? ' is-collapsed' : ''}`
              }
              inert={!planMain && miniPreview.collapsed}
              aria-hidden={!planMain && miniPreview.collapsed ? true : undefined}
              style={
                planMain && (placement || drawingFixture) ? { cursor: 'crosshair' } : undefined
              }
              onPointerDownCapture={
                planMain
                  ? (event) => {
                      if (!placement) return onDrawPointerDown(event)
                      if (event.button !== 0) return
                      event.stopPropagation()
                      const point = toWorld(svgRef.current, event)
                      placeModel(point && { point, snap: !event.altKey })
                    }
                  : undefined
              }
            >
              <PlanView
                reviewUnderlay={review.underlay}
                svgRef={svgRef}
                navigatePlan={planMain}
                space={hardscape?.preview ?? space}
                outlineEditing={
                  planMain && !drawingFixture && !placement && outline.editingId && outline.layer
                    ? { fixtureId: outline.editingId, layer: outline.layer }
                    : undefined
                }
                hardscape={
                  planMain && !drawingFixture && !placement && planHardscape
                    ? {
                        ...planHardscape,
                        onSelect: (kind) => {
                          outline.close()
                          select(null)
                          planHardscape.onSelect(kind)
                        },
                      }
                    : undefined
                }
                shopType={shopType}
                layout={state.layout}
                market={market}
                issues={issues}
                assets={assetMap}
                selectedId={state.selectedId}
                onItemPointerDown={
                  canEditModels
                    ? (item, event) => {
                        outline.close()
                        hardscape?.deselect()
                        onItemPointerDown(item, event)
                      }
                    : undefined
                }
                onFixturePointerDown={(fixture, event) => {
                  if (outline.editingId !== fixture.id) outline.close()
                  hardscape?.deselect()
                  onFixturePointerDown(fixture, event)
                }}
                onResizeHandlePointerDown={canEditModels ? onResizeHandlePointerDown : undefined}
                onRotateHandlePointerDown={canEditModels ? onRotateHandlePointerDown : undefined}
                guide={rotationGuide}
                onFixtureResize={
                  planMain && !drawingFixture && !placement ? onFixtureResize : undefined
                }
                onFixtureRotate={
                  planMain && !drawingFixture && !placement ? onFixtureRotate : undefined
                }
                fixturePreview={fixturePreview}
                onBackgroundPointerDown={() => {
                  outline.close()
                  hardscape?.deselect()
                  dispatch({ type: 'select', id: null })
                }}
                compact={!planMain}
                spacing={showSpacing}
                title={`${baseNode.name} 平面`}
              />
              {!planMain && (
                <button
                  type="button"
                  className="view-switch"
                  aria-label="切换到平面"
                  title="点击切换到平面"
                  onClick={() => switchView('plan')}
                />
              )}
              {!planMain && <MiniPreviewCollapse preview={miniPreview} />}
            </div>
            <MiniPreviewRestore preview={miniPreview} />
          </div>
        </section>
      }
      right={
        <>
          {hardscape?.card}
          <div className="wb-card">
            <StagePanel
              title={STAGE_TITLES[stage]}
              first={[
                {
                  label: '新建副本',
                  title: '在同一层另存一份，原来的保留，之后在副本上修改',
                  onClick: copyNode,
                  disabled: busy || create.isPending,
                },
              ]}
              second={
                stage === 'plan' || stage === 'space'
                  ? {
                      label: stage === 'space' ? '保存为方案' : '开始渲染',
                      onClick: advance,
                      primary: true,
                      disabled:
                        busy || create.isPending || (stage !== 'space' && errors.length > 0),
                    }
                  : undefined
              }
              hint={
                errors.length > 0 && stage !== 'space'
                  ? '解决检查中的问题后才能开始渲染。'
                  : undefined
              }
            />
            <ErrorMessage error={actionError} />
          </div>

          {!hardscape?.selected && selectedFixture && (
            <WallBasePropertiesCard
              key={selectedFixture.id}
              fixture={
                fixturePreview?.fixtureId === selectedFixture.id && !fixturePreview.turning
                  ? {
                      ...selectedFixture,
                      w: fixturePreview.rect.maxX - fixturePreview.rect.minX,
                      d: fixturePreview.rect.maxZ - fixturePreview.rect.minZ,
                    }
                  : selectedFixture
              }
              label={`墙面基层${String((state.layout.fixtures?.indexOf(selectedFixture) ?? 0) + 1).padStart(2, '0')}`}
              siStyle={siStyle}
              editor={outline.editor}
              spaceHeight={space.height}
              rotationPreview={fixturePreview?.turning ? fixturePreview.rotation : undefined}
              problem={
                saveState === 'conflict'
                  ? '当前节点已在其他窗口修改，墙面编辑尚未保存。'
                  : saveState === 'error'
                    ? '墙面编辑保存失败，修改仍保留在当前窗口。'
                    : fixtureProblem?.id === selectedFixture.id
                      ? fixtureProblem.message
                      : undefined
              }
              onResolveProblem={
                saveState === 'conflict'
                  ? () => void reloadDraft()
                  : saveState === 'error'
                    ? () => void flush()
                    : undefined
              }
              problemAction={
                saveState === 'conflict' ? '载入最新保存的内容并放弃本地修改' : '重试保存'
              }
              onPatch={patchFixture}
              onRotate={(rotation) =>
                dispatch({ type: 'turnFixture', id: selectedFixture.id, rotation })
              }
              onFinish={(finish) =>
                dispatch({ type: 'setFixtureFinish', id: selectedFixture.id, finish })
              }
              onDelete={() => {
                outline.close()
                dispatch({ type: 'remove', id: selectedFixture.id })
              }}
              onDeselect={() => {
                outline.close()
                select(null)
              }}
            />
          )}
          {!hardscape?.selected &&
            !selectedFixture &&
            canEditModels &&
            (selected?.led ? (
              <LedPanel
                key={selected.id}
                item={selected}
                space={space}
                shopType={shopType}
                layout={state.layout}
                projectId={projectId}
                dispatch={dispatch}
              />
            ) : (
              <PropertiesPanel
                layout={state.layout}
                projectId={projectId}
                market={market}
                selected={selected}
                assetMap={assetMap}
                space={space}
                dispatch={dispatch}
                onRotate={rotateSelected}
                onDuplicate={duplicateFurniture}
                copiedFurnitureName={copiedFurniture?.name}
              />
            ))}

          <IssuesPanel issues={issues} errorCount={errors.length} />
        </>
      }
    />
  )
}
