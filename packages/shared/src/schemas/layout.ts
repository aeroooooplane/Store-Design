import { ledFaces, ledMatches } from '../catalog/led.ts'
import { z } from 'zod'
import {
  isDisplayPanel,
  isWallArt,
  wallArtSize,
  WALL_ART_DEPTH,
  LEGACY_WALL_ART_DEPTH,
  WALL_ART_ID,
} from '../catalog/wall-art.ts'
import { advertisingScreenName, portraitScreenFootprint } from '../catalog/advertising-screen.ts'
import { EDGE_UNBOXING_ID, EDGE_STOOL_Z } from '../catalog/attached-stools.ts'
import { ModelArtworkSchema } from '../catalog/model-artwork.ts'
import { LightboxProductSchema } from '../catalog/lightbox.ts'
import {
  CustomLogoTextSchema,
  customLogoSize,
  isCustomLogo,
  DEFAULT_LOGO_TEXT,
} from '../catalog/custom-logo.ts'
import { ItemFunctionSchema, PlanStrategySchema } from '../enums.ts'
import {
  nearestQuarter,
  obbBounds,
  obbCorners,
  obbInsidePolygon,
  placedBox,
  polygonOverlapsObb,
  quarterTilt,
  segmentIntersectsObbInterior,
  turnPoint,
} from '../geometry/index.ts'
import type { Point, Rect } from '../geometry/index.ts'
import { EPSILON_M, roundM } from '../units.ts'
import { fixtureIssues } from '../fixtures/index.ts'
import { mountedFixture } from '../fixtures/surfaces.ts'
import { fixtureOutline, fixtureOutlineProblem, MAX_FIXTURE_VERTICES } from '../fixtures/outline.ts'
import { embeddedWall } from '../mounting/embedded.ts'
import { itemMount, itemsCollide, mountedWall, verticalRange } from '../mounting/index.ts'
import { hasFacadeMount, resolveFacadeMounts } from '../mounting/facade.ts'
import { InstallationSchema } from './asset.ts'
import { modelWithinBoundary } from '../placement/index.ts'
import type { AssetExtent } from './asset.ts'
import { CoordinateSchema, NameSchema, PointSchema, SizeSchema } from './common.ts'
import { openingPieces } from './space.ts'
import type { IssueSeverity, Space } from './space.ts'

export const MAX_LAYOUT_ITEMS = 200

/**
 * Turn of a prop in degrees, any angle from 0 to below 360 (confirmed by the user, 2026-10-14/15).
 * Same convention as the viewer: three.js rotation.y = −rotation, a quarter turn takes +Z to −X.
 */
export const RotationSchema = z.number().finite().min(0).lt(360)
export type Rotation = z.infer<typeof RotationSchema>

/** An angle in degrees brought into 0 ≤ angle < 360, to a tenth of a degree. */
export function normalizeRotation(angle: number): Rotation {
  // Wrap first, then round: rounding first leaves float noise from the wrap (124.60000000000002).
  const tenth = Math.round((((angle % 360) + 360) % 360) * 10) / 10
  return tenth >= 360 ? 0 : tenth + 0
}

/** Smallest and largest LOGO scale (see LayoutItemSchema.scale). */
export const MIN_ITEM_SCALE = 0.2
export const MAX_ITEM_SCALE = 5

/**
 * One placed prop. Positioned by footprint centre. `w`/`d` are the footprint at the nearest
 * quarter turn of `rotation` (swapped at 90° and 270°); any further angle turns that box about
 * its centre (see itemCorners). They must equal the real asset size (props are never stretched
 * or mirrored), times `scale` for a LOGO.
 */
export const LayoutItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  assetId: z
    .string()
    .regex(/^asset-\d+$/)
    .nullable(),
  function: ItemFunctionSchema,
  name: NameSchema,
  cx: CoordinateSchema,
  cz: CoordinateSchema,
  rotation: RotationSchema,
  w: SizeSchema,
  d: SizeSchema,
  h: SizeSchema,
  /** Parametric stand-in while the real model is missing; shown as such in the UI. */
  placeholder: z.boolean().default(false),
  /** Locked items are kept in place by the planner and the agent. */
  locked: z.boolean().default(false),
  /** Wall and ceiling pieces (LOGO, 画面); absent for props standing on the floor. */
  mount: InstallationSchema.optional(),
  /** Lease-line anchor and outward face of a separately placed LOGO. */
  facadeMount: z
    .object({
      point: PointSchema,
      outward: PointSchema,
      depthAxis: z.enum(['x', 'z']),
      recess: z.number().min(0).max(1),
    })
    .optional(),
  /** Height of the bottom above the floor (metres) for wall and ceiling pieces. */
  elevation: z.number().finite().min(0).max(20).optional(),
  /**
   * Uniform scale of a LOGO (signage) against its model, absent at 1; other props keep their true
   * size. `w`/`d`/`h` already include it.
   */
  scale: z.number().finite().min(MIN_ITEM_SCALE).max(MAX_ITEM_SCALE).optional(),
  /** The editable text of the built-in custom logo. Absent on other catalogue models. */
  logoText: CustomLogoTextSchema.optional(),
  /** 开箱桌随桌坐凳，未设置时原样显示。 */
  hideStools: z.boolean().optional(),
  /** One continuous display, measured along the finished face in metres. */
  led: z
    .object({
      host: z.string().max(64).nullable(),
      face: z.string().max(48),
      horizontal: z.boolean(),
      offset: z.number().min(0).max(1000),
      columns: z.int().min(1).max(312),
      rows: z.int().min(1).max(312),
      left: z.int().min(0).max(312),
      fit: z.enum(['cover', 'contain']),
      path: z.array(PointSchema).min(2).max(257),
    })
    .optional(),
  /** Instance-specific screen/lightbox picture; null restores the catalogue picture. */
  artwork: ModelArtworkSchema.nullable().optional(),
  /** Domestic product template; absent keeps legacy catalogue artwork. Uploads take precedence. */
  lightboxProduct: LightboxProductSchema.optional(),
  /** Older lightboxes start with their aspect ratio locked. */
  lightboxRatioLocked: z.boolean().optional(),
})

export const RelaxationSchema = z.object({
  rule: z.string().trim().min(1).max(64),
  target: z.number().finite(),
  actual: z.number().finite(),
})

export const PlanningSchema = z.object({
  /** 生成时的逐项数量记录；手动编辑后仅作为历史基线。 */
  demand: z
    .array(
      z.object({
        id: z.string().max(50),
        label: z.string().max(120),
        required: z.int().min(0).max(200),
        placed: z.int().min(0).max(200),
        placeholders: z.int().min(0).max(200),
        reason: z.string().max(500).nullable(),
      }),
    )
    .max(100)
    .optional(),
  strategy: PlanStrategySchema,
  requested: z.int().min(0).max(MAX_LAYOUT_ITEMS),
  placed: z.int().min(0).max(MAX_LAYOUT_ITEMS),
  /** Soft rules that were relaxed to fit the space, e.g. main aisle 1.2 m → 1.0 m. */
  relaxations: z.array(RelaxationSchema).max(20).default([]),
  note: z.string().trim().max(500).nullable().default(null),
})

export const FIXTURE_KINDS = ['hollow_partition'] as const
export const FixtureKindSchema = z.enum(FIXTURE_KINDS)
export type FixtureKind = z.infer<typeof FixtureKindSchema>
export const MAX_FIXTURES = 50

export const WallBaseFinishSchema = z.enum(['si_aluminum', 'matte_white_gypsum'])
export type WallBaseFinish = z.infer<typeof WallBaseFinishSchema>
export const DEFAULT_WALL_BASE_FINISH: WallBaseFinish = 'si_aluminum'

/**
 * A hard-finish piece drawn on the plan (硬装构件). For now only 空心隔板: a box built around
 * accessory cabinets. Width and depth are local dimensions before rotation about the centre.
 */
const FixtureOutlineCoordinateSchema = z.number().min(-0.5).max(0.5)
export const FixtureSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    kind: FixtureKindSchema,
    cx: CoordinateSchema,
    cz: CoordinateSchema,
    w: SizeSchema,
    d: SizeSchema,
    h: SizeSchema,
    /** Plan angle in degrees. Existing partitions without an angle are at 0°. */
    rotation: RotationSchema.optional(),
    /** Older fixtures use the node's SI finish when omitted. */
    finish: WallBaseFinishSchema.optional(),
    /** Vertices as fractions of width and depth, in the unturned local frame. Missing means a rectangle. */
    outline: z
      .array(z.tuple([FixtureOutlineCoordinateSchema, FixtureOutlineCoordinateSchema]))
      .min(3)
      .max(MAX_FIXTURE_VERTICES)
      .optional(),
  })
  .superRefine((fixture, ctx) => {
    if (!fixture.outline) return
    const message = fixtureOutlineProblem(fixtureOutline(fixture))
    if (message) ctx.addIssue({ code: 'custom', path: ['outline'], message })
  })
export type Fixture = z.output<typeof FixtureSchema>

export const LayoutSchema = z
  .object({
    schemaVersion: z.literal(3),
    items: z.array(LayoutItemSchema).max(MAX_LAYOUT_ITEMS),
    planning: PlanningSchema.nullable().default(null),
    /** Hard-finish pieces (空心隔板); absent in layouts without any. */
    fixtures: z.array(FixtureSchema).max(MAX_FIXTURES).optional(),
  })
  .superRefine((layout, ctx) => {
    const seen = new Set<string>()
    layout.items.forEach((item, index) => {
      if (seen.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `道具编号重复：${item.id}`,
          path: ['items', index, 'id'],
        })
      }
      seen.add(item.id)
      if (
        item.led &&
        (item.function !== 'screen' ||
          item.assetId !== null ||
          item.mount !== 'embedded' ||
          item.rotation !== 0 ||
          item.placeholder)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'LED 屏只能内嵌在墙面',
          path: ['items', index, 'led'],
        })
      }
      if (item.logoText !== undefined && !isCustomLogo(item)) {
        ctx.addIssue({
          code: 'custom',
          message: '只有自定义LOGO可修改文字',
          path: ['items', index, 'logoText'],
        })
      }
    })
  })

export type LayoutItem = z.output<typeof LayoutItemSchema>
export type Layout = z.output<typeof LayoutSchema>
export type LayoutInput = z.input<typeof LayoutSchema>

type Placed = Pick<LayoutItem, 'cx' | 'cz' | 'w' | 'd'> & { rotation?: number | undefined }

/**
 * Axis-aligned rectangle around an item: its footprint at a quarter turn, the bounds of the
 * turned box otherwise. Collision and fit checks use the true box (itemCorners, placedBox).
 */
export function itemFootprint(item: Placed): Rect {
  return obbBounds(placedBox(item))
}

/** The four corners of the box an item takes, turned by its tilt off the nearest quarter turn. */
export function itemCorners(item: Placed): [Point, Point, Point, Point] {
  return obbCorners(placedBox(item))
}

/** What an item's rotation adds to its nearest quarter turn, in degrees (−45 ≤ tilt < 45). */
export function itemTilt(item: { rotation?: number | undefined }): number {
  return quarterTilt(item.rotation ?? 0)
}

export type LayoutIssueCode =
  | 'item_outside_boundary'
  | 'item_overlaps_obstacle'
  | 'item_overlap'
  | 'item_blocks_entrance'
  | 'item_too_tall'
  | 'item_not_on_wall'
  | 'item_not_in_wall'
  | 'item_extent_blocked'
  | 'fixture_outside_boundary'
  | 'fixture_overlaps_item'
  | 'item_asset_unknown'
  | 'item_asset_size_mismatch'

export interface LayoutIssue {
  code: LayoutIssueCode
  severity: IssueSeverity
  message: string
  itemIds: string[]
}

/** What the asset contract needs to know about a catalogue model. */
export interface AssetFit {
  id?: string
  footprint: { w: number; d: number; h: number }
  placeable: boolean
  /** The whole model around a smaller body (a 开箱桌 with its stools), see AssetExtentSchema. */
  extent?: AssetExtent | null
}

/**
 * An offset in the model's own frame (X, Z) after a layout rotation, on the plan. Same
 * convention as facingAfter and the viewer (three.js rotation.y = −rotation).
 */
export function turnOffset(x: number, z: number, rotation: number): [number, number] {
  return turnPoint(x, z, rotation)
}

/**
 * Where the whole model of an item stands on the plan: its centre and rotated size. Equal to the
 * item's footprint unless the catalogue model has a smaller body (see AssetFit.extent).
 */
export function modelBox(
  item: Pick<LayoutItem, 'cx' | 'cz' | 'w' | 'd' | 'rotation'> &
    Partial<Pick<LayoutItem, 'hideStools' | 'assetId' | 'function'>>,
  asset: Pick<AssetFit, 'extent'> | undefined,
): { cx: number; cz: number; w: number; d: number } {
  const extent =
    item.function === 'unboxing_table' && item.hideStools
      ? null
      : asset && item.assetId === EDGE_UNBOXING_ID
        ? { w: 1.8, d: 0.25 + EDGE_STOOL_Z + 0.23, cx: 0, cz: (EDGE_STOOL_Z + 0.23 - 0.25) / 2 }
        : asset?.extent
  if (!extent) return { cx: item.cx, cz: item.cz, w: item.w, d: item.d }
  const [dx, dz] = turnOffset(extent.cx, extent.cz, item.rotation)
  const size = rotatedFootprint({ footprint: { ...extent, h: 0 } }, item.rotation)
  return { cx: item.cx + dx, cz: item.cz + dz, w: size.w, d: size.d }
}

/**
 * Footprint of a real model as an item stores it: at the nearest quarter turn of `rotation`
 * (width and depth swapped at 90° and 270°). Props are never stretched.
 */
export function rotatedFootprint(
  asset: Pick<AssetFit, 'footprint'>,
  rotation: number,
): { w: number; d: number; h: number } {
  const quarter = nearestQuarter(rotation)
  const swap = quarter === 90 || quarter === 270
  return {
    w: swap ? asset.footprint.d : asset.footprint.w,
    d: swap ? asset.footprint.w : asset.footprint.d,
    h: asset.footprint.h,
  }
}

/** Why an item cannot use a catalogue model, or null when it fits. */
export type AssetFitProblem = 'unknown' | 'not_placeable' | 'size'

/**
 * An item that references a catalogue model must keep the model's true size; a LOGO may be
 * scaled uniformly (`scale`). Models without a web model (信息化物料 for now) may only be used
 * as placeholders.
 */
export function assetFitProblem(
  item: Pick<LayoutItem, 'placeholder' | 'rotation' | 'w' | 'd' | 'h'> &
    Partial<Pick<LayoutItem, 'function' | 'scale' | 'assetId' | 'mount' | 'logoText'>>,
  asset: AssetFit | undefined,
): AssetFitProblem | null {
  if (!asset) return 'unknown'
  if (!asset.placeable && !item.placeholder) return 'not_placeable'
  const scale = item.scale ?? 1
  if (isCustomLogo(item)) {
    const expected = customLogoSize(item.logoText ?? DEFAULT_LOGO_TEXT, scale, item.rotation)
    const size = wallArtSize(item)
    const expectedDepth = wallArtSize({ ...expected, rotation: item.rotation }).d
    return item.function === 'signage' &&
      [size.w, size.h].every((n) => Number.isFinite(n) && n >= 0.001 && n <= 50) &&
      Math.abs(size.d - expectedDepth) <= EPSILON_M
      ? null
      : 'size'
  }
  if (asset.id === WALL_ART_ID && isWallArt(item)) {
    return (item.mount === 'wall' || item.mount === 'embedded' || item.mount === 'ceiling') &&
      item.function === 'signage' &&
      scale === 1 &&
      [WALL_ART_DEPTH, LEGACY_WALL_ART_DEPTH].some(
        (depth) => Math.abs(wallArtSize(item).d - depth) < 0.000001,
      )
      ? null
      : 'size'
  }
  if (scale !== 1 && item.function !== 'signage') return 'size'
  const expected = scaledSize(rotatedFootprint(asset, item.rotation), scale)
  const differs = (size: { w: number; d: number; h: number }) =>
    (['w', 'd', 'h'] as const).some((k) => Math.abs(item[k] - size[k]) > EPSILON_M)
  if (
    item.function === 'screen' &&
    advertisingScreenName(asset.id) &&
    !differs(portraitScreenFootprint(expected, item.rotation))
  )
    return null
  // Items placed before the body was corrected keep the whole model's size until reopened
  // (fitBodyFootprints); they are still the real model.
  const legacy = asset.extent
    ? rotatedFootprint({ footprint: { ...asset.extent, h: asset.footprint.h } }, item.rotation)
    : null
  return differs(expected) && (!legacy || differs(legacy)) ? 'size' : null
}

/**
 * Items placed with the whole model's size (before body-footprint.json corrected their model)
 * moved to the body: its size, and its centre where the body stands within the model. Other
 * items are returned unchanged, so this is safe to apply to any layout, any number of times.
 */
export function fitBodyFootprints(layout: Layout, assets: ReadonlyMap<string, AssetFit>): Layout {
  let changed = false
  const items = layout.items.map((item) => {
    const asset = item.assetId === null ? undefined : assets.get(item.assetId)
    if (!asset?.extent || item.placeholder) return item
    const legacy = rotatedFootprint(
      { footprint: { ...asset.extent, h: asset.footprint.h } },
      item.rotation,
    )
    if (Math.abs(item.w - legacy.w) > EPSILON_M || Math.abs(item.d - legacy.d) > EPSILON_M)
      return item
    const body = rotatedFootprint(asset, item.rotation)
    if (Math.abs(item.w - body.w) <= EPSILON_M && Math.abs(item.d - body.d) <= EPSILON_M)
      return item
    const [dx, dz] = turnOffset(asset.extent.cx, asset.extent.cz, item.rotation)
    changed = true
    return { ...item, cx: roundMm(item.cx - dx), cz: roundMm(item.cz - dz), w: body.w, d: body.d }
  })
  return changed ? { ...layout, items } : layout
}

const roundMm = (v: number) => Math.round(v * 1000) / 1000 + 0

/** A size times a uniform scale, to the millimetre (as stored). */
function scaledSize(size: { w: number; d: number; h: number }, scale: number) {
  if (scale === 1) return size
  return { w: roundM(size.w * scale), d: roundM(size.d * scale), h: roundM(size.h * scale) }
}

/**
 * A LOGO (signage) scaled uniformly against its model: `scale` is clamped to
 * MIN_ITEM_SCALE–MAX_ITEM_SCALE and the size follows; the centre stays. A piece on a wall should
 * be snapped back onto it afterwards (wallMountSnap). Other props are returned unchanged.
 */
export function scaleItem<T extends Pick<LayoutItem, 'function' | 'rotation' | 'w' | 'd' | 'h'>>(
  item: T & { scale?: number | undefined },
  asset: Pick<AssetFit, 'footprint'>,
  scale: number,
): T & { scale?: number | undefined } {
  if (item.function !== 'signage') return item
  const clamped = Math.min(
    MAX_ITEM_SCALE,
    Math.max(MIN_ITEM_SCALE, Math.round(scale * 1000) / 1000),
  )
  const { scale: _old, ...rest } = item
  const size = scaledSize(rotatedFootprint(asset, item.rotation), clamped)
  return { ...(rest as T), ...size, ...(clamped === 1 ? {} : { scale: clamped }) }
}

/**
 * Items must reference known catalogue models at their true size (see assetFitProblem).
 * This is a contract violation rather than a design issue, so callers reject such layouts.
 */
export function checkAssetFit(
  layout: Layout,
  assets: ReadonlyMap<string, AssetFit>,
): LayoutIssue[] {
  const issues: LayoutIssue[] = []
  for (const item of layout.items) {
    if (item.assetId === null) continue
    const problem = assetFitProblem(item, assets.get(item.assetId))
    if (problem === 'unknown' || problem === 'not_placeable') {
      issues.push({
        code: 'item_asset_unknown',
        severity: 'error',
        message:
          problem === 'unknown'
            ? `${item.name}引用的模型 ${item.assetId} 不存在`
            : `${item.name}引用的模型 ${item.assetId} 还没有网页模型，只能作为占位摆放`,
        itemIds: [item.id],
      })
    } else if (problem === 'size') {
      issues.push({
        code: 'item_asset_size_mismatch',
        severity: 'error',
        message: `${item.name}的尺寸与真实模型不符，模型不可拉伸`,
        itemIds: [item.id],
      })
    }
  }
  return issues
}

/**
 * Hard constraints: within one metre of the boundary, clear of obstacles, entrances and each other, and below
 * the ceiling; a wall piece off the wall is only a warning. Wall and ceiling pieces hang above
 * the floor, so they do not block entrances or clash with floor props (see itemsCollide).
 * Aisle widths and spacing are soft rules handled by the planner.
 */
export function validateLayout(
  space: Space,
  layout: Layout,
  assets?: ReadonlyMap<string, AssetFit>,
): LayoutIssue[] {
  const issues: LayoutIssue[] = []
  // The true box of each item: turned by its tilt off the nearest quarter turn.
  const footprints = resolveFacadeMounts(layout, space).items.map((item) => ({
    item,
    box: placedBox(item),
  }))

  const surfaces = layout.items.some((item) => item.led)
    ? ledFaces(space, layout.fixtures ?? [], undefined, layout)
    : []
  for (const { item, box } of footprints) {
    if (item.led) {
      if (!ledMatches(item, surfaces, space))
        issues.push({
          code: 'item_not_in_wall',
          severity: 'error',
          message: 'LED 屏超出安装面或基层深度不足，请重新选择安装面',
          itemIds: [item.id],
        })
      continue
    }
    const mount = itemMount(item)
    // A built-in piece's body is inside the wall, beyond the boundary, clear of the floor.
    const builtIn = mount === 'embedded'
    const asset = item.assetId && !item.placeholder ? assets?.get(item.assetId) : undefined
    const facadeMounted = hasFacadeMount(item, space)
    if (
      !facadeMounted &&
      !modelWithinBoundary({ ...item, ...modelBox(item, asset) }, space.boundary)
    ) {
      issues.push({
        code: 'item_outside_boundary',
        severity: 'error',
        message: `${item.name}超出空间边界外扩1米的允许范围`,
        itemIds: [item.id],
      })
    }
    space.obstacles.forEach((obstacle, index) => {
      if (!builtIn && polygonOverlapsObb(obstacle.polygon, box)) {
        issues.push({
          code: 'item_overlaps_obstacle',
          severity: 'error',
          message: `${item.name}与${obstacle.label ?? `障碍物 ${index + 1}`}重叠`,
          itemIds: [item.id],
        })
      }
    })
    space.entrances.forEach((entrance, index) => {
      if (mount !== 'floor') return
      // An entrance along several edges is checked piece by piece, not along its chord.
      const pieces = openingPieces(space, entrance) ?? [entrance]
      if (pieces.some((p) => segmentIntersectsObbInterior(p.a, p.b, box))) {
        issues.push({
          code: 'item_blocks_entrance',
          severity: 'error',
          message: `${item.name}压在入口 ${index + 1} 上`,
          itemIds: [item.id],
        })
      }
    })
    if (verticalRange(item)[1] > space.height + EPSILON_M) {
      issues.push({
        code: 'item_too_tall',
        severity: 'error',
        message: `${item.name}高度超过层高`,
        itemIds: [item.id],
      })
    }
    if (
      builtIn &&
      !mountedFixture(item, layout.fixtures ?? [], layout.items) &&
      !embeddedWall(item, space, isDisplayPanel(item) ? layout.fixtures : [], layout.items)
    ) {
      issues.push({
        code: 'item_not_in_wall',
        severity: 'warning',
        message: `${item.name}的正面没有落在墙面上`,
        itemIds: [item.id],
      })
    }
    if (
      mount === 'wall' &&
      !facadeMounted &&
      !mountedFixture(item, layout.fixtures ?? [], layout.items) &&
      !mountedWall(item, space, layout.fixtures, layout.items)
    ) {
      issues.push({
        code: 'item_not_on_wall',
        severity: 'warning',
        message: `${item.name}没有贴在墙上`,
        itemIds: [item.id],
      })
    }
  }

  footprints.forEach((first, i) => {
    for (const second of footprints.slice(i + 1)) {
      if (itemsCollide(first.item, second.item)) {
        issues.push({
          code: 'item_overlap',
          severity: 'error',
          message: `${first.item.name}与${second.item.name}重叠`,
          itemIds: [first.item.id, second.item.id],
        })
      }
    }
  })
  issues.push(...fixtureIssues(space, layout))

  // The stools of a 开箱桌 (the model beyond its body) may reach a wall or another prop: worth a
  // look, not an error (confirmed by the user, 2026-10-15).
  if (assets) {
    for (const { item } of footprints) {
      const asset = item.assetId === null ? undefined : assets.get(item.assetId)
      if (
        (!asset?.extent && item.assetId !== EDGE_UNBOXING_ID) ||
        item.placeholder ||
        (item.function === 'unboxing_table' && item.hideStools)
      )
        continue
      const whole = { ...item, ...modelBox(item, asset) }
      const wholeBox = placedBox(whole)
      const blocked =
        !obbInsidePolygon(wholeBox, space.boundary) ||
        space.obstacles.some((o) => polygonOverlapsObb(o.polygon, wholeBox)) ||
        footprints.some(({ item: other }) => other.id !== item.id && itemsCollide(whole, other))
      if (blocked) {
        issues.push({
          code: 'item_extent_blocked',
          severity: 'warning',
          message: `${item.name}的凳子压到墙、障碍物或其他道具`,
          itemIds: [item.id],
        })
      }
    }
  }
  return issues
}
