import { usePlanNavigation } from './plan-editor/usePlanNavigation.ts'
import { useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  ComponentProps,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  Ref,
} from 'react'
import {
  MODEL_BOUNDARY_MARGIN_M,
  WALL_THICKNESS_M,
  wallContours,
  advertisingScreenName,
  LEGACY_PORTRAIT_SCREENS,
  modelDisplayName,
  isWallArt,
  wallArtSize,
  isCustomLogo,
  customLogoFootprint,
  DEFAULT_LOGO_TEXT,
  facingAfter,
  itemElevation,
  itemMount,
  itemTilt,
  fixtureOutline,
  facadePlanSpans,
  resolveFacadeMounts,
  exteriorFacadeSpan,
  mToMm,
  modelDisplayHeight,
  worktopHeight,
  mainEntrance,
  modelBox,
  mountedWall,
  embeddedWall,
  obbCorners,
  placedBox,
  polygonArea,
  rotationHandle,
  sceneFrame,
  widthAxis,
  widthEnds,
} from '@store/shared'
import type {
  Asset,
  Fixture,
  FixtureDragPreview,
  FixtureEdge,
  Issue,
  Layout,
  LayoutItem,
  Market,
  Point,
  ShopType,
  SiStyle,
  Space,
} from '@store/shared'
import {
  LABEL_OFFSET_EM,
  avoidOverlaps,
  dimensionChains,
  openingLines,
  overallDimensions,
  radiusMarks,
  symbolBaseRotation,
  tickHalf,
} from './plan-drawing.ts'
import { ItemFunctionIcon } from '../../components/StoreIcons.tsx'
import type { RadiusMark, TextBox } from './plan-drawing.ts'
import { placeSpacingLabels, spacingItems, spacingMarks } from './plan-spacing.ts'
import { attachedStools } from '@store/shared'
import { planSymbolUrl, renderShapes, usePlanSymbols } from './plan-symbols.ts'
import type { PlanSymbol } from './plan-symbols.ts'
import { ceilingModel } from '../viewer3d/ceiling-geometry.ts'
import { WallBaseOutlineLayer } from './wall-base-polygon/WallBaseOutlineLayer.tsx'
import './hardscape-plan.css'

export type HardscapeKind = 'ceiling' | 'facade'

export interface PlanHardscape {
  ceiling: boolean
  si: SiStyle
  selected: HardscapeKind | null
  onSelect: (kind: HardscapeKind) => void
}

function hardscapeTarget(plan: PlanHardscape, kind: HardscapeKind, label: string) {
  return {
    className: 'hardscape-plan-hit',
    role: 'button',
    'aria-label': label,
    'aria-pressed': plan.selected === kind,
    tabIndex: 0,
    onPointerDown: (event: ReactPointerEvent<SVGElement>) => event.stopPropagation(),
    onClick: () => plan.onSelect(kind),
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      event.stopPropagation()
      plan.onSelect(kind)
    },
  }
}

function planItemName(
  item: LayoutItem,
  assets: PlanViewProps['assets'],
  market: Market | undefined,
) {
  const asset = item.assetId ? assets?.get(item.assetId) : undefined
  return modelDisplayName(item.assetId, asset?.name ?? item.name, market)
}

export interface PlanViewProps {
  space: Space
  /** Island shops have no perimeter walls; other walls have outline-only bands. */
  shopType?: ShopType | undefined
  layout?: Layout | null | undefined
  issues?: Issue[] | undefined
  /** Catalogue entries: plan symbols, names and front directions. */
  assets?: ReadonlyMap<string, Asset> | undefined
  market?: Market | undefined
  selectedId?: string | null | undefined
  onItemPointerDown?:
    ((item: LayoutItem, event: ReactPointerEvent<SVGGElement>) => void) | undefined
  /**
   * Pointer down on the selected prop's rotation handle (drawn only when this is given): the
   * editor turns the prop while the pointer moves (see snapRotation).
   */
  onRotateHandlePointerDown?:
    ((item: LayoutItem, event: ReactPointerEvent<SVGGElement>) => void) | undefined
  onBackgroundPointerDown?: (() => void) | undefined
  hardscape?: PlanHardscape | undefined
  outlineEditing?:
    { fixtureId: string; layer: ComponentProps<typeof WallBaseOutlineLayer> } | undefined
  /**
   * Pointer down on an end of a LOGO (drawn, on hover, only when this is given): the editor
   * resizes it while the pointer moves, the other end staying put (see scaleFromEnd).
   */
  onResizeHandlePointerDown?:
    ((item: LayoutItem, end: -1 | 1, event: ReactPointerEvent<SVGGElement>) => void) | undefined
  onFixturePointerDown?:
    ((fixture: Fixture, event: ReactPointerEvent<SVGGElement>) => void) | undefined
  /** The wall a prop being turned has snapped to, highlighted while turning. */
  guide?: { a: Point; b: Point } | null | undefined
  onFixtureResize?:
    | ((
        fixture: Fixture,
        edge: FixtureEdge | [FixtureEdge, FixtureEdge],
        event: ReactPointerEvent<SVGElement>,
      ) => void)
    | undefined
  onFixtureRotate?: ((fixture: Fixture, event: ReactPointerEvent<SVGGElement>) => void) | undefined
  /** The exact partition footprint that will be applied when the pointer is released. */
  fixturePreview?:
    (FixtureDragPreview & { fixtureId?: string; turning?: boolean }) | null | undefined
  reviewUnderlay?: ReactNode
  navigatePlan?: boolean
  svgRef?: Ref<SVGSVGElement> | undefined
  /** Compact thumbnails hide labels and dimensions. */
  compact?: boolean | undefined
  /**
   * Delivery drawing (manuals' style): numbered yellow badges instead of names, matching the
   * legend (deliveryLegend), and the main customer-flow arrow.
   */
  numbers?: Readonly<Record<string, number>> | undefined
  /** Clear distances around the 软装 props (see plan-spacing.ts); off unless asked for. */
  spacing?: boolean | undefined
  title: string
}

type FixtureRect = Pick<Fixture, 'cx' | 'cz' | 'w' | 'd' | 'rotation'>

const fixtureTransform = ({ cx, cz, rotation }: FixtureRect) =>
  rotation ? `rotate(${rotation} ${cx} ${cz})` : undefined

function FixturePreview({
  preview,
  fontSize,
  fixture,
}: {
  fixture?: Fixture | undefined
  preview: FixtureDragPreview & { turning?: boolean }
  fontSize: number
}) {
  const { minX, minZ, maxX, maxZ } = preview.rect
  const f = {
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    w: maxX - minX,
    d: maxZ - minZ,
    rotation: preview.rotation,
  }
  const shape = fixtureOutline({ ...f, outline: fixture?.outline })
  const top = Math.min(...shape.map((point) => point[1]))
  return (
    <g className="plan-fixture-preview" aria-hidden="true">
      {fixture?.outline ? (
        <polygon className="plan-fixture-draft" points={points(shape)} />
      ) : (
        <rect
          className="plan-fixture-draft"
          x={minX}
          y={minZ}
          width={f.w}
          height={f.d}
          transform={fixtureTransform(f)}
        />
      )}
      {preview.guides.map(({ a, b }, index) => (
        <line key={index} className="plan-fixture-guide" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
      ))}
      <text x={f.cx} y={top - fontSize * 0.4} fontSize={fontSize * 0.85} textAnchor="middle">
        {preview.turning ? `${f.rotation ?? 0}°` : `${mToMm(f.w)} × ${mToMm(f.d)} mm`}
      </text>
    </g>
  )
}

const points = (polygon: readonly Point[]) => polygon.map((p) => p.join(',')).join(' ')

/** Brand yellow (SI1.0 p.11), used for the numbered badges of delivery plans. */
const BADGE_YELLOW = '#ffd200'

/** Numbered badge of a prop; colours are attributes so an exported image keeps them. */
function NumberBadge({ no, x, y, size }: { no: number; x: number; y: number; size: number }) {
  return (
    <g className="plan-badge">
      <rect
        x={x - size / 2}
        y={y - size / 2}
        width={size}
        height={size}
        rx={size * 0.2}
        fill={BADGE_YELLOW}
      />
      <text
        x={x}
        y={y}
        fontSize={size * 0.58}
        fontWeight={700}
        fill="#1f2328"
        textAnchor="middle"
        dominantBaseline="central"
      >
        {String(no).padStart(2, '0')}
      </text>
    </g>
  )
}

/** 主客流方向: from the main entrance into the shop. */
function FlowArrow({
  from,
  inward,
  length,
  fontSize,
}: {
  from: Point
  inward: Point
  length: number
  fontSize: number
}) {
  const start: Point = [from[0] + inward[0] * 0.15, from[1] + inward[1] * 0.15]
  const end: Point = [start[0] + inward[0] * length, start[1] + inward[1] * length]
  const head = fontSize * 0.7
  const side: Point = [-inward[1], inward[0]]
  const tip = (k: number): Point => [
    end[0] - inward[0] * head + side[0] * head * 0.5 * k,
    end[1] - inward[1] * head + side[1] * head * 0.5 * k,
  ]
  // Beside the middle of the shaft, clear of it (five characters at 0.8 × fontSize).
  const away = fontSize * 2.4
  const label: Point = [
    (start[0] + end[0]) / 2 + side[0] * away,
    (start[1] + end[1]) / 2 + side[1] * away,
  ]
  const half = fontSize * 0.07
  const neck: Point = [end[0] - inward[0] * head * 0.9, end[1] - inward[1] * head * 0.9]
  const shaft: Point[] = [
    [start[0] + side[0] * half, start[1] + side[1] * half],
    [neck[0] + side[0] * half, neck[1] + side[1] * half],
    [neck[0] - side[0] * half, neck[1] - side[1] * half],
    [start[0] - side[0] * half, start[1] - side[1] * half],
  ]
  return (
    <g className="plan-flow">
      {/* A filled shaft: plan lines do not scale, which would make a stroked one vanish. */}
      <polygon points={points(shaft)} fill="#36495c" />
      <polygon points={points([end, tip(1), tip(-1)])} fill="#36495c" />
      <text
        x={label[0]}
        y={label[1]}
        fontSize={fontSize * 0.8}
        fill="#36495c"
        textAnchor="middle"
        dominantBaseline="middle"
      >
        主客流方向
      </text>
    </g>
  )
}

/** Short edge marker on the side the model faces (blocks only; symbols show it themselves). */
function frontMarker(item: LayoutItem, asset: Asset | undefined) {
  if (!asset?.front || asset.front === 'any') return null
  const [fx, fz] = facingAfter(asset.front, item.rotation)
  const hx = item.w / 2
  const hz = item.d / 2
  return (
    <line
      className="plan-front"
      x1={item.cx + fx * hx - Math.abs(fz) * hx * 0.6}
      y1={item.cz + fz * hz - Math.abs(fx) * hz * 0.6}
      x2={item.cx + fx * hx + Math.abs(fz) * hx * 0.6}
      y2={item.cz + fz * hz + Math.abs(fx) * hz * 0.6}
    />
  )
}

/** A prop without a plan symbol: an outlined block; placeholders are dashed and crossed. */
function block(item: LayoutItem) {
  const x = item.cx - item.w / 2
  const y = item.cz - item.d / 2
  const inset = Math.min(0.03, item.w / 6, item.d / 6)
  return (
    <g className={item.placeholder ? 'plan-block placeholder' : 'plan-block'}>
      <rect x={x} y={y} width={item.w} height={item.d} />
      {item.placeholder ? (
        <path d={`M${x} ${y}L${x + item.w} ${y + item.d}M${x + item.w} ${y}L${x} ${y + item.d}`} />
      ) : (
        <rect x={x + inset} y={y + inset} width={item.w - inset * 2} height={item.d - inset * 2} />
      )}
    </g>
  )
}

/** A wall or ceiling piece: a dashed outline over whatever stands below it. */
function mountedBlock(item: LayoutItem) {
  return (
    <rect
      className="plan-mounted"
      x={item.cx - item.w / 2}
      y={item.cz - item.d / 2}
      width={item.w}
      height={item.d}
    />
  )
}

/**
 * Where a wall piece's number or label goes: on its back edge, along the wall, so it stays clear
 * of the cabinet below; a ceiling piece (or one off the wall) keeps its centre.
 */
function mountedAnchor(
  item: LayoutItem,
  space: Space,
  layout?: Layout | null,
): { at: Point; angle: number } {
  const mount = itemMount(item)
  const face =
    mount === 'wall'
      ? mountedWall(item, space, layout?.fixtures, layout?.items)
      : mount === 'embedded'
        ? embeddedWall(item, space, layout?.fixtures, layout?.items)
        : null
  if (!face) return { at: [item.cx, item.cz], angle: 0 }
  // On the wall face: a wall piece's back edge, a built-in piece's front edge.
  const side = mount === 'embedded' ? 1 : -1
  const at: Point = [
    item.cx + (side * face.inward[0] * item.w) / 2,
    item.cz + (side * face.inward[1] * item.d) / 2,
  ]
  return { at, angle: face.along === 'x' ? 0 : -90 }
}

// SI2.0 手册 p.143、杭州城北万象城 PL-03/04：200 mm 是含设备的留位总深，
// 不是额外增加的深度。只扩展平面符号，屏幕正面、吸附、三维和实际尺寸不变。
const SCREEN_RECESS = 0.2
const SCREEN_FACE_BAND = 0.07

function embeddedSymbol(
  item: LayoutItem,
  asset: Asset | undefined,
  space: Space,
  layout?: Layout | null,
) {
  const wall = embeddedWall(item, space, layout?.fixtures, layout?.items)
  const screen =
    item.function === 'screen' &&
    (advertisingScreenName(item.assetId) ||
      LEGACY_PORTRAIT_SCREENS.has(item.assetId ?? '') ||
      (asset?.name ?? item.name).includes('广告机'))
  // 斜墙与拖动预览可能没有正交宿主。外层已经绕原中心旋转余角，这里只取最接近的直角方向。
  const modelFront = asset?.front && asset.front !== 'any' ? asset.front : '+Z'
  const facing = facingAfter(modelFront, item.rotation - itemTilt(item))
  const normal = screen && (!wall || itemTilt(item)) ? facing : wall?.inward
  const [nx, nz] = normal ?? [0, 0]
  const depth = nx ? item.w : item.d
  const extra = screen ? Math.max(0, SCREEN_RECESS - depth) : 0
  const frame = {
    x: item.cx - item.w / 2 - (nx > 0 ? extra : 0),
    y: item.cz - item.d / 2 - (nz > 0 ? extra : 0),
    width: item.w + Math.abs(nx) * extra,
    height: item.d + Math.abs(nz) * extra,
  }
  const edge = (inset: number) => {
    const x = item.cx + nx * (item.w / 2 - inset)
    const z = item.cz + nz * (item.d / 2 - inset)
    return nx
      ? { x1: x, y1: frame.y, x2: x, y2: frame.y + frame.height }
      : { x1: frame.x, y1: z, x2: frame.x + frame.width, y2: z }
  }
  const drawing = (
    <g className="plan-embedded">
      <rect {...frame} />
      {screen && (
        <line {...edge(Math.min(SCREEN_FACE_BAND, depth))} style={{ strokeWidth: '0.7px' }} />
      )}
      {normal && <line {...edge(0)} />}
    </g>
  )
  return { frame, drawing }
}

function symbolFor(item: LayoutItem, asset: Asset | undefined, symbol: PlanSymbol | undefined) {
  if (!asset || !symbol || item.placeholder) return null
  // SI1.0 普通中岛桌的源图例与模型相反；在绑定处校正，保留布局及三维角度。
  const bindingRotation = asset.id === 'asset-408124' ? 180 : 0
  const rotation =
    item.rotation + symbolBaseRotation(asset.front, asset.footprint, symbol.size) + bindingRotation
  // A scaled LOGO draws its symbol scaled the same (1 symbol unit = 1 mm of the model).
  const scale = 0.001 * (item.scale ?? 1)
  return (
    <g
      className="plan-symbol"
      transform={`translate(${item.cx} ${item.cz}) rotate(${rotation}) scale(${scale}) translate(${-symbol.center[0]} ${-symbol.center[1]})`}
    >
      {renderShapes(symbol.shapes)}
    </g>
  )
}

/**
 * The rotation handle of the selected prop: a short stalk from behind the prop to a round grip
 * (see rotationHandle), turning with the prop.
 */
function RotateHandle({
  item,
  size,
  onPointerDown,
  partition = false,
}: {
  item: FixtureRect & { id: string }
  size: number
  onPointerDown: (event: ReactPointerEvent<SVGGElement>) => void
  partition?: boolean
}) {
  const shape = { ...item, w: partition ? item.d : item.w, rotation: item.rotation ?? 0 }
  const [hx, hz] = rotationHandle(shape, size * 2.2)
  const [bx, bz] = rotationHandle(shape, 0)
  return (
    <g
      className="plan-rotate-handle"
      data-rotate-handle={partition ? undefined : item.id}
      data-fixture-rotate={partition ? item.id : undefined}
      onPointerDown={onPointerDown}
    >
      {partition && <title>拖动旋转墙面基层</title>}
      <line x1={bx} y1={bz} x2={hx} y2={hz} />
      <circle cx={hx} cy={hz} r={size * 0.55} />
    </g>
  )
}

/**
 * The plan as a store drawing: unfilled walls outside the boundary (none for island shops), a
 * red lease line, columns, the entrance, every prop as its true-size plan symbol (or a block),
 * names with heights, dimension chains along every edge (a radius for arcs) and the area.
 * Units are metres with SVG y = plan z (both point down); line widths do not scale with zoom.
 */
import { ledBand } from '@store/shared'
export function PlanView({
  space,
  shopType = 'side_hall',
  layout: inputLayout,
  issues = [],
  assets,
  market,
  selectedId,
  onItemPointerDown,
  onRotateHandlePointerDown,
  guide,
  onResizeHandlePointerDown,
  onBackgroundPointerDown,
  hardscape,
  outlineEditing,
  onFixturePointerDown,
  onFixtureResize,
  onFixtureRotate,
  fixturePreview,
  reviewUnderlay,
  navigatePlan = false,
  svgRef,
  compact = false,
  numbers,
  spacing = false,
  title,
}: PlanViewProps) {
  const layout = useMemo(
    () => inputLayout && resolveFacadeMounts(inputLayout, space),
    [inputLayout, space],
  )
  const hatch = `hatch-${useId().replace(/:/g, '')}`
  const bounds = useMemo(() => {
    const xs = space.boundary.map((p) => p[0])
    const zs = space.boundary.map((p) => p[1])
    return {
      minX: Math.min(...xs),
      minZ: Math.min(...zs),
      maxX: Math.max(...xs),
      maxZ: Math.max(...zs),
    }
  }, [space])
  const walls = useMemo(() => wallContours(space, shopType), [space, shopType])
  const facadeOutline = useMemo(
    () => facadePlanSpans(space, shopType).map((span) => exteriorFacadeSpan(space, span)),
    [space, shopType],
  )
  const ceilingVisible = hardscape?.ceiling
  const si = hardscape?.si
  const ceilingItems = layout?.items
  const ceilingPlan = useMemo(
    () => (ceilingVisible && si ? ceilingModel(space, shopType, si, ceilingItems) : null),
    [ceilingVisible, si, space, shopType, ceilingItems],
  )
  const width = bounds.maxX - bounds.minX
  const depth = bounds.maxZ - bounds.minZ
  const span = Math.max(width, depth, 1)
  const fontSize = Math.min(0.24, Math.max(0.11, span / 60))
  // The selected prop gets a rotation handle when the editor can turn it.
  const rotatable =
    onRotateHandlePointerDown && !compact
      ? layout?.items.find(
          (item) =>
            item.id === selectedId &&
            !item.locked &&
            // A wall or built-in piece takes its angle from the wall it is on.
            itemMount(item) !== 'wall' &&
            itemMount(item) !== 'embedded',
        )
      : undefined
  const dimOffset = WALL_THICKNESS_M + fontSize * 2.4
  const { dims, radii } = useMemo(() => {
    if (compact) return { dims: [], radii: [] as RadiusMark[] }
    const marks = radiusMarks(space, dimOffset)
    // Chains whose labels would overlap earlier ones move one dimension step further out.
    const step = fontSize * 2.4
    const chains = avoidOverlaps(dimensionChains(space, dimOffset), marks, fontSize, step)
    return {
      dims: [...chains, ...overallDimensions(space, chains, dimOffset, step, marks)],
      radii: marks,
    }
  }, [compact, space, dimOffset, fontSize])
  // Editing reserves the whole legal area before adding the first prop, so crossing a wall
  // cannot move the pointer's world coordinates. Static plans only expand for exterior props.
  const exteriorModels = layout?.items.some((item) =>
    obbCorners(
      placedBox({
        ...item,
        ...modelBox(
          item,
          !item.placeholder && item.assetId ? assets?.get(item.assetId) : undefined,
        ),
      }),
    ).some(([x, z]) => x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ),
  )
  const modelPad =
    onItemPointerDown || exteriorModels ? MODEL_BOUNDARY_MARGIN_M + fontSize * 2.2 : 0
  const pad = Math.max(compact ? WALL_THICKNESS_M + 0.15 : dimOffset + fontSize * 2.2, modelPad)
  const bottomPad = compact ? pad : pad + fontSize * 2
  // Room beyond `pad` for chains farther out than a straight edge's (overall sizes, arcs).
  const extra = useMemo(() => {
    if (!dims.length && !radii.length) return { left: 0, top: 0, right: 0, bottom: 0 }
    const ends = [...dims.flatMap((d) => [d.a, d.b]), ...radii.map((m) => m.end)]
    const reach = (beyond: number) => {
      const more = beyond + fontSize * 2.2 - pad
      return more > 1e-6 ? more : 0
    }
    return {
      left: reach(Math.max(0, ...ends.map((p) => bounds.minX - p[0]))),
      top: reach(Math.max(0, ...ends.map((p) => bounds.minZ - p[1]))),
      right: reach(Math.max(0, ...ends.map((p) => p[0] - bounds.maxX))),
      bottom: reach(Math.max(0, ...ends.map((p) => p[1] - bounds.maxZ))),
    }
  }, [dims, radii, bounds, fontSize, pad])
  const viewBox = `${bounds.minX - pad - extra.left} ${bounds.minZ - pad - extra.top} ${width + pad * 2 + extra.left + extra.right} ${depth + pad + bottomPad + extra.top + extra.bottom}`

  const navigation = navigatePlan && !compact
  const planRef = usePlanNavigation(svgRef, viewBox, navigation, onBackgroundPointerDown)
  const flagged = new Set(
    issues.filter((i) => i.severity === 'error').flatMap((i) => i.itemIds ?? []),
  )
  // The item under the pointer: its own tooltip shows the category icon, name and size.
  const [hover, setHover] = useState<{ item: LayoutItem; x: number; y: number } | null>(null)
  const assetOf = (item: LayoutItem) => (item.assetId ? assets?.get(item.assetId) : undefined)
  const symbolUrls = (layout?.items ?? []).flatMap((item) => {
    const url = planSymbolUrl(assetOf(item))
    return url && !item.placeholder ? [url] : []
  })
  const symbols = usePlanSymbols(symbolUrls)
  const entrance = mainEntrance(space)
  // Halfway along the main entrance on the boundary (for an arc storefront on the arc, not on
  // its chord). The label sits there once, just outside, between the wall and the dimensions.
  const { front, entrance: entranceMid } = sceneFrame(space)
  const entranceLabel: Point | null = entrance
    ? [
        entranceMid[0] + front[0] * (WALL_THICKNESS_M + fontSize * 0.9),
        entranceMid[1] + front[1] * (WALL_THICKNESS_M + fontSize * 0.9),
      ]
    : null
  const area = polygonArea(space.boundary)
  const spacings = useMemo(() => {
    if (!spacing || compact || !layout) return []
    // Prop names (or numbers) stay readable: a spacing number never covers them.
    const blocked: TextBox[] = layout.items
      .filter((item) => itemMount(item) === 'floor')
      .map((item) => ({
        center: [item.cx, item.cz + (numbers ? 0 : fontSize * 0.3)],
        axis: [1, 0],
        halfW: numbers
          ? fontSize * 0.65
          : Math.max(planItemName(item, assets, market).length, 7) * fontSize * 0.25,
        halfH: numbers ? fontSize * 0.65 : fontSize * 0.9,
      }))
    const marks = spacingMarks(space, spacingItems(layout.items, assets), {
      fixtures: layout.fixtures ?? [],
    })
    return placeSpacingLabels(marks, fontSize * 0.8, blocked)
  }, [spacing, compact, layout, assets, space, numbers, fontSize, market])

  return (
    <svg
      ref={planRef}
      className={compact ? 'plan plan-compact' : 'plan'}
      viewBox={viewBox}
      role={
        hardscape && (facadeOutline.length > 0 || (ceilingPlan && ceilingPlan.kind !== 'none'))
          ? 'group'
          : 'img'
      }
      aria-label={title}
      onPointerDown={(event) => {
        if (!navigation && event.target === event.currentTarget) onBackgroundPointerDown?.()
      }}
    >
      <title>{title}</title>
      <defs>
        <pattern
          id={hatch}
          patternUnits="userSpaceOnUse"
          width={0.08}
          height={0.08}
          patternTransform="rotate(45)"
        >
          <path d="M0 0V0.08M0 0H0.08" className="plan-hatch-line" />
        </pattern>
      </defs>

      <polygon
        className="plan-floor"
        points={points(space.boundary)}
        onPointerDown={navigation ? undefined : onBackgroundPointerDown}
      />
      {reviewUnderlay}
      {walls.map((wall, i) => (
        <polygon
          key={`wf${i}`}
          className="plan-wall plan-wall-line"
          fill="none"
          points={points(wall)}
        />
      ))}
      <polygon className="plan-lease" points={points(space.boundary)}>
        <title>租赁线</title>
      </polygon>
      {hardscape && ceilingPlan && ceilingPlan.kind !== 'none' && (
        <g aria-label="天花投影">
          {ceilingPlan.parts
            .filter((part) => part.finish === 'film' || part.finish === 'strip')
            .map((part, index) => (
              <polygon
                key={index}
                points={points(part.polygon)}
                className="hardscape-ceiling-panel"
              />
            ))}
          <polygon
            points={points(space.boundary)}
            data-ceiling-outline=""
            className="hardscape-ceiling-edge"
            data-selected={hardscape.selected === 'ceiling' || undefined}
          />
          <polygon
            points={points(space.boundary)}
            {...hardscapeTarget(hardscape, 'ceiling', '选中天花')}
          />
        </g>
      )}
      {facadeOutline.map(({ a, b }, index) => (
        <line
          key={index}
          className="facade-plan-span"
          data-facade-span=""
          data-selected={hardscape?.selected === 'facade' || undefined}
          x1={a[0]}
          y1={a[1]}
          x2={b[0]}
          y2={b[1]}
        >
          <title>门楣投影</title>
        </line>
      ))}
      {space.obstacles.map((o, i) => (
        <polygon key={`o${i}`} className="plan-obstacle" fill="none" points={points(o.polygon)}>
          <title>{o.label ?? '障碍物'}</title>
        </polygon>
      ))}
      {/* Openings follow the boundary: one across several edges is drawn piece by piece. */}
      {space.openEdges.flatMap((e, i) =>
        openingLines(space, e).map(([a, b], k) => (
          <line
            key={`open${i}-${k}`}
            className="plan-open-edge"
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
          />
        )),
      )}
      {space.entrances.flatMap((e, i) =>
        openingLines(space, e).map(([a, b], k) => (
          <line
            key={`e${i}-${k}`}
            className="plan-entrance"
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
          >
            <title>{e.kind === 'main' ? '主入口' : '入口'}</title>
          </line>
        )),
      )}

      {/* 墙面基层只绘制轮廓与斜网格，内嵌道具绘制在上方。 */}
      {(layout?.fixtures ?? [])
        .filter((f) => f.id !== fixturePreview?.fixtureId)
        .map((f) => (
          <g
            key={f.id}
            className={['plan-fixture', f.id === selectedId ? 'selected' : '']
              .filter(Boolean)
              .join(' ')}
            data-fixture-id={f.id}
            aria-label={`墙面基层（${mToMm(f.w)} × ${mToMm(f.d)} × ${mToMm(f.h)} mm）`}
            onPointerDown={
              onFixturePointerDown ? (event) => onFixturePointerDown(f, event) : undefined
            }
          >
            {f.outline || outlineEditing?.fixtureId === f.id ? (
              <polygon
                className="plan-fixture-shape"
                points={points(
                  outlineEditing?.fixtureId === f.id
                    ? outlineEditing.layer.points
                    : fixtureOutline(f),
                )}
                fill={`url(#${hatch})`}
              />
            ) : (
              <rect
                className="plan-fixture-shape"
                x={f.cx - f.w / 2}
                y={f.cz - f.d / 2}
                width={f.w}
                height={f.d}
                transform={fixtureTransform(f)}
                fill={`url(#${hatch})`}
              />
            )}
          </g>
        ))}

      {hardscape &&
        facadeOutline.map(({ a, b }, index) => (
          <line
            key={index}
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
            {...hardscapeTarget(
              hardscape,
              'facade',
              facadeOutline.length === 1 ? '选中门头' : '选中门头第 ' + (index + 1) + ' 段',
            )}
          />
        ))}

      {/* Floor props first, so the wall and ceiling pieces above them stay on top. */}
      {[...(layout?.items ?? [])]
        .sort((a, b) => Number(itemMount(a) !== 'floor') - Number(itemMount(b) !== 'floor'))
        .map((item) => {
          if (item.led)
            return (
              <g
                key={item.id}
                className="plan-item mounted"
                data-item-id={item.id}
                onPointerDown={(e) => onItemPointerDown?.(item, e)}
              >
                <polygon
                  points={ledBand(item.led.path)
                    .map((p) => p.join(','))
                    .join(' ')}
                  fill={
                    flagged.has(item.id)
                      ? '#ffb9ad'
                      : selectedId === item.id
                        ? '#ffdc30'
                        : '#d5e2ed'
                  }
                  stroke="#232527"
                  strokeWidth={0.01}
                />
                <polyline
                  points={item.led.path.map((p) => p.join(',')).join(' ')}
                  stroke={selectedId === item.id ? '#c48a00' : '#161617'}
                  strokeWidth={0.022}
                  fill="none"
                />
                {!compact && (
                  <text
                    x={item.led.path[0]![0] * 0.5 + item.led.path.at(-1)![0] * 0.5}
                    y={item.led.path[0]![1] * 0.5 + item.led.path.at(-1)![1] * 0.5 - 0.08}
                    textAnchor="middle"
                    fontSize={fontSize}
                    fill="currentColor"
                    stroke="white"
                    strokeWidth=".025"
                    paintOrder="stroke"
                  >
                    {numbers?.[item.id] ?? 'LED 屏'}
                  </text>
                )}
              </g>
            )
          const asset = assetOf(item)
          const mounted = itemMount(item) !== 'floor'
          const url = planSymbolUrl(asset)
          const symbol = url ? symbols.get(url) : undefined
          const embedded =
            itemMount(item) === 'embedded' ? embeddedSymbol(item, asset, space, layout) : null
          const drawing =
            embedded?.drawing ?? (mounted ? mountedBlock(item) : symbolFor(item, asset, symbol))
          const anchor = mounted ? mountedAnchor(item, space, layout) : null
          const classes = [
            'plan-item',
            mounted ? 'mounted' : '',
            flagged.has(item.id) ? 'has-issue' : '',
            item.id === selectedId ? 'selected' : '',
          ]
          const name = planItemName(item, assets, market)
          const top = worktopHeight(item)
          // Boxes are drawn at the nearest quarter turn and turned by the rest; plan symbols
          // already turn by the whole rotation.
          const tilt = itemTilt(item)
          const turn = tilt ? `rotate(${tilt} ${item.cx} ${item.cz})` : undefined
          return (
            <g
              key={item.id}
              className={classes.filter(Boolean).join(' ')}
              data-item-id={item.id}
              onPointerDown={(event) => {
                setHover(null)
                onItemPointerDown?.(item, event)
              }}
              onPointerEnter={(event) => setHover({ item, x: event.clientX, y: event.clientY })}
              onPointerMove={(event) =>
                // Move the tooltip only when the pointer has really gone somewhere: the drawing
                // is a big SVG and re-rendering it on every pixel would make hovering drag.
                setHover((h) =>
                  h && Math.abs(h.x - event.clientX) + Math.abs(h.y - event.clientY) > 2
                    ? { ...h, x: event.clientX, y: event.clientY }
                    : h,
                )
              }
              onPointerLeave={() => setHover(null)}
            >
              {attachedStools(item).map(({ x, z, w, d }) => (
                <rect
                  key={x + ',' + z}
                  className="plan-attached-stool"
                  transform={`translate(${item.cx} ${item.cz}) rotate(${item.rotation})`}
                  x={x - w / 2}
                  y={z - d / 2}
                  width={w}
                  height={d}
                  rx={0.055}
                  fill="none"
                  stroke="#787878"
                  strokeWidth="0.8"
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              ))}
              {drawing && !mounted ? drawing : <g transform={turn}>{drawing ?? block(item)}</g>}
              {!drawing && <g transform={turn}>{frontMarker(item, asset)}</g>}
              <rect
                className="plan-item-frame"
                {...(embedded?.frame ?? {
                  x: item.cx - item.w / 2,
                  y: item.cz - item.d / 2,
                  width: item.w,
                  height: item.d,
                })}
                transform={turn}
              />
              {item.facadeMount && onItemPointerDown && (
                <rect
                  data-facade-logo-hit=""
                  x={item.cx - item.w / 2}
                  y={item.cz - item.d / 2}
                  width={item.w}
                  height={item.d}
                  transform={turn}
                  fill="transparent"
                  stroke="transparent"
                  strokeWidth={8}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="all"
                />
              )}
              {!compact && numbers?.[item.id] !== undefined && (
                <NumberBadge
                  no={numbers[item.id] ?? 0}
                  x={anchor ? anchor.at[0] : item.cx}
                  y={anchor ? anchor.at[1] : item.cz}
                  size={fontSize * 1.3}
                />
              )}
              {!compact && !numbers && anchor && (
                <text
                  className="plan-label"
                  x={anchor.at[0]}
                  y={anchor.at[1]}
                  fontSize={fontSize * 0.7}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={
                    anchor.angle
                      ? `rotate(${anchor.angle} ${anchor.at[0]} ${anchor.at[1]})`
                      : undefined
                  }
                >
                  {itemMount(item) === 'embedded'
                    ? name
                    : `${name} 离地${mToMm(itemElevation(item))}`}
                </text>
              )}
              {!compact && !numbers && !anchor && (
                <text
                  className="plan-label"
                  x={item.cx}
                  y={item.cz}
                  fontSize={fontSize * 0.8}
                  textAnchor="middle"
                >
                  <tspan x={item.cx} dy={-fontSize * 0.15}>
                    {name}
                  </tspan>
                  <tspan x={item.cx} dy={fontSize * 0.95}>
                    {top !== undefined ? `H${mToMm(top)}` : `H:${mToMm(item.h)}mm`}
                  </tspan>
                </text>
              )}
            </g>
          )
        })}

      {/* LOGO ends: grips that show on hover; dragging one resizes the LOGO uniformly. */}
      {onResizeHandlePointerDown &&
        !compact &&
        (layout?.items ?? []).map((item) => {
          const asset = assetOf(item)
          if (item.function !== 'signage' || item.locked || !asset) return null
          const [ux, uz] = widthAxis(item)
          const grip = fontSize * 0.45
          return widthEnds(
            item,
            isCustomLogo(item)
              ? customLogoFootprint(item.logoText ?? DEFAULT_LOGO_TEXT)
              : isWallArt(item)
                ? wallArtSize(item)
                : asset.footprint,
          ).map(([x, z], k) => (
            <g
              key={`resize-${item.id}-${k}`}
              className={
                item.id === selectedId ? 'plan-resize-handle selected' : 'plan-resize-handle'
              }
              data-resize-handle={`${item.id}:${k ? 1 : -1}`}
              style={{ cursor: Math.abs(ux) >= Math.abs(uz) ? 'ew-resize' : 'ns-resize' }}
              onPointerDown={(event) => onResizeHandlePointerDown(item, k ? 1 : -1, event)}
            >
              <circle className="plan-resize-hit" cx={x} cy={z} r={grip * 1.3} />
              <rect x={x - grip / 2} y={z - grip / 2} width={grip} height={grip} />
            </g>
          ))
        })}

      {!compact &&
        onFixtureResize &&
        layout?.fixtures
          ?.filter(
            (f) =>
              f.id === selectedId &&
              !f.outline &&
              f.id !== fixturePreview?.fixtureId &&
              f.id !== outlineEditing?.fixtureId,
          )
          .map((f) => {
            const x1 = f.cx - f.w / 2
            const x2 = f.cx + f.w / 2
            const z1 = f.cz - f.d / 2
            const z2 = f.cz + f.d / 2
            const insetX = Math.min(f.w / 5, fontSize)
            const insetZ = Math.min(f.d / 5, fontSize)
            const guides: [FixtureEdge, Point, Point, number][] = [
              ['minX', [x1, z1 + insetZ], [x1, z2 - insetZ], f.w],
              ['maxX', [x2, z1 + insetZ], [x2, z2 - insetZ], f.w],
              ['minZ', [x1 + insetX, z1], [x2 - insetX, z1], f.d],
              ['maxZ', [x1 + insetX, z2], [x2 - insetX, z2], f.d],
            ]
            const cornerRadius = Math.min(fontSize * 0.23, f.w / 5, f.d / 5)
            return (
              <g key={f.id} data-fixture-handles={f.id} transform={fixtureTransform(f)}>
                {(
                  [
                    [x1, z1],
                    [x2, z1],
                    [x1, z2],
                    [x2, z2],
                  ] as Point[]
                ).map(([x, z], i) => {
                  const dx = i % 2 ? 1 : -1,
                    dz = i >= 2 ? 1 : -1
                  return (
                    <g key={i} className="wall-corner" transform={`translate(${x} ${z})`}>
                      {onFixtureRotate && (
                        <g
                          className="wall-corner-turn"
                          onPointerDown={(event) => onFixtureRotate(f, event)}
                        >
                          <line
                            x1={0}
                            y1={0}
                            x2={dx * fontSize * 1.45}
                            y2={dz * fontSize * 1.45}
                            stroke="transparent"
                            strokeWidth={17}
                            vectorEffect="non-scaling-stroke"
                          />
                          <g
                            transform={`translate(${dx * fontSize * 1.45} ${dz * fontSize * 1.45}) scale(${fontSize})`}
                          >
                            <circle r={1} />
                            <path
                              d="M.45 -.22 A.5 .5 0 1 0 .45 .22 M.45 -.65V-.22H0"
                              fill="none"
                              strokeWidth={1.6}
                              vectorEffect="non-scaling-stroke"
                            />
                          </g>
                        </g>
                      )}
                      <circle className="plan-fixture-corner" r={cornerRadius} />
                      <circle
                        r={cornerRadius}
                        fill="transparent"
                        stroke="transparent"
                        strokeWidth={9}
                        vectorEffect="non-scaling-stroke"
                        style={{
                          pointerEvents: 'all',
                          cursor: dx === dz ? 'nwse-resize' : 'nesw-resize',
                        }}
                        onPointerDown={(event) =>
                          onFixtureResize(
                            f,
                            [dx < 0 ? 'minX' : 'maxX', dz < 0 ? 'minZ' : 'maxZ'],
                            event,
                          )
                        }
                      />
                    </g>
                  )
                })}
                {guides.map(([edge, a, b, thickness]) => (
                  <line
                    key={edge}
                    data-fixture-edge={edge}
                    className="plan-fixture-edge"
                    style={
                      f.rotation
                        ? {
                            cursor: ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][
                              Math.round((f.rotation + (edge.endsWith('Z') ? 90 : 0)) / 45) % 4
                            ],
                          }
                        : undefined
                    }
                    x1={a[0]}
                    y1={a[1]}
                    x2={b[0]}
                    y2={b[1]}
                    strokeWidth={Math.min(fontSize * 1.5, thickness / 2)}
                    onPointerDown={(event) => onFixtureResize(f, edge, event)}
                  />
                ))}
              </g>
            )
          })}
      {!compact &&
        onFixtureRotate &&
        !fixturePreview &&
        layout?.fixtures
          ?.filter(
            (fixture) =>
              fixture.id === selectedId &&
              (!onFixtureResize || fixture.outline) &&
              fixture.id !== outlineEditing?.fixtureId,
          )
          .map((fixture) => (
            <RotateHandle
              key={fixture.id}
              item={fixture}
              partition
              size={fontSize}
              onPointerDown={(event) => onFixtureRotate(fixture, event)}
            />
          ))}
      {fixturePreview && (
        <FixturePreview
          preview={fixturePreview}
          fixture={layout?.fixtures?.find((fixture) => fixture.id === fixturePreview.fixtureId)}
          fontSize={fontSize}
        />
      )}
      {guide && (
        <line
          className="plan-rotate-guide"
          x1={guide.a[0]}
          y1={guide.a[1]}
          x2={guide.b[0]}
          y2={guide.b[1]}
        />
      )}
      {rotatable && onRotateHandlePointerDown && (
        <RotateHandle
          item={rotatable}
          size={fontSize}
          onPointerDown={(event) => onRotateHandlePointerDown(rotatable, event)}
        />
      )}

      {spacings.map((m, i) => {
        const half = tickHalf(m.a, m.b, fontSize * 0.25)
        return (
          <g key={`s${i}`} className="plan-spacing">
            <line x1={m.a[0]} y1={m.a[1]} x2={m.b[0]} y2={m.b[1]} />
            {[m.a, m.b].map((p, k) => (
              <line
                key={k}
                x1={p[0] - half[0]}
                y1={p[1] - half[1]}
                x2={p[0] + half[0]}
                y2={p[1] + half[1]}
              />
            ))}
            <text
              x={m.text.center[0]}
              y={m.text.center[1]}
              fontSize={fontSize * 0.8}
              textAnchor="middle"
              dominantBaseline="middle"
              transform={
                m.angle ? `rotate(${m.angle} ${m.text.center[0]} ${m.text.center[1]})` : undefined
              }
            >
              {m.label}
            </text>
          </g>
        )
      })}

      {!compact && numbers && entrance && (
        <FlowArrow
          from={entranceMid}
          inward={[-front[0], -front[1]]}
          length={Math.min(1.4, Math.max(0.6, depth * 0.18))}
          fontSize={fontSize}
        />
      )}
      {!compact && entranceLabel && (
        <text
          className="plan-entrance-label"
          x={entranceLabel[0]}
          y={entranceLabel[1]}
          fontSize={fontSize}
          textAnchor="middle"
          dominantBaseline="middle"
        >
          主入口
        </text>
      )}

      {dims.map((d, i) => {
        const tick = fontSize * 0.35
        // 45° to the dimension line, so it stays visible on slanted edges.
        const half = tickHalf(d.a, d.b, tick)
        const mid: Point = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2]
        const text: Point = [
          mid[0] + d.outward[0] * fontSize * 0.7,
          mid[1] + d.outward[1] * fontSize * 0.7,
        ]
        // From just outside the wall, or from where the dimension says (a stub, or nothing).
        const ext = (from: Point, to: Point, start: Point | undefined) => (
          <line
            x1={start ? start[0] : from[0] + d.outward[0] * (WALL_THICKNESS_M + 0.04)}
            y1={start ? start[1] : from[1] + d.outward[1] * (WALL_THICKNESS_M + 0.04)}
            x2={to[0] + d.outward[0] * tick}
            y2={to[1] + d.outward[1] * tick}
          />
        )
        return (
          <g key={`d${i}`} className="plan-dim">
            <line x1={d.a[0]} y1={d.a[1]} x2={d.b[0]} y2={d.b[1]} />
            {ext(d.from, d.a, d.extA)}
            {ext(d.to, d.b, d.extB)}
            {[d.a, d.b].map((p, k) => (
              <line
                key={k}
                className="plan-dim-tick"
                x1={p[0] - half[0]}
                y1={p[1] - half[1]}
                x2={p[0] + half[0]}
                y2={p[1] + half[1]}
              />
            ))}
            <text
              x={text[0]}
              y={text[1]}
              fontSize={fontSize}
              textAnchor="middle"
              dominantBaseline="middle"
              transform={`rotate(${d.angle} ${text[0]} ${text[1]})`}
            >
              {d.label}
            </text>
          </g>
        )
      })}

      {radii.map((m, i) => {
        // A radial leader from outside up to the arc, its arrow touching the arc, "R…" beyond.
        const head = fontSize * 0.45
        const side: Point = [-m.outward[1] * head * 0.3, m.outward[0] * head * 0.3]
        const neck: Point = [m.at[0] + m.outward[0] * head, m.at[1] + m.outward[1] * head]
        const text: Point = [
          m.end[0] + m.outward[0] * fontSize * LABEL_OFFSET_EM,
          m.end[1] + m.outward[1] * fontSize * LABEL_OFFSET_EM,
        ]
        return (
          <g key={`r${i}`} className="plan-dim plan-radius">
            <line x1={m.at[0]} y1={m.at[1]} x2={m.end[0]} y2={m.end[1]} />
            <polygon
              points={points([
                m.at,
                [neck[0] + side[0], neck[1] + side[1]],
                [neck[0] - side[0], neck[1] - side[1]],
              ])}
              fill="#6b7280"
            />
            <text
              x={text[0]}
              y={text[1]}
              fontSize={fontSize}
              textAnchor="middle"
              dominantBaseline="middle"
              transform={`rotate(${m.angle} ${text[0]} ${text[1]})`}
            >
              {m.label}
            </text>
          </g>
        )
      })}

      {!compact && (
        <text
          className="plan-info"
          x={bounds.minX - pad - extra.left + fontSize}
          y={bounds.maxZ + bottomPad + extra.bottom - fontSize * 0.8}
          fontSize={fontSize}
        >
          面积 {area.toFixed(1)} m² · 层高 {mToMm(space.height)} mm
        </text>
      )}

      {outlineEditing && !compact && (
        <WallBaseOutlineLayer key={outlineEditing.fixtureId} {...outlineEditing.layer} />
      )}

      {hover &&
        createPortal(
          <div
            className="plan-hover"
            style={{ left: hover.x + 14, top: hover.y + 16 }}
            role="tooltip"
          >
            <ItemFunctionIcon fn={hover.item.function} name={hover.item.name} size={14} />
            <b>{planItemName(hover.item, assets, market)}</b>
            <small>
              {mToMm(hover.item.w)} × {mToMm(hover.item.d)} ×{' '}
              {mToMm(modelDisplayHeight(hover.item))} mm
            </small>
          </div>,
          document.body,
        )}
    </svg>
  )
}
