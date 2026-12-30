import * as THREE from 'three'
import { WallSeamLayer } from './wall-seam-layer.ts'
import type { SeamInput } from './wall-seam-plan.ts'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import {
  defaultCameras,
  facadeKind,
  facadeWallSpace,
  supportsFacade,
  advertisingScreenName,
  isWallArt,
  isDisplayPanel,
  wallArtSize,
  wallArtFromCorner,
  frontCorners,
  itemElevation,
  itemMount,
  itemTilt,
  modelBox,
  scaleFromCorner,
  turnPoint,
  supportsModelArtwork,
} from '@store/shared'
import type {
  Asset,
  Camera,
  Corner,
  Fixture,
  Layout,
  LayoutItem,
  Market,
  ModelSize,
  Point,
  RenderBackground,
  ShopType,
  SiStyle,
  Space,
} from '@store/shared'
import { finishModel } from './finish-model.ts'
import { prepareModelTextures } from './prepare-textures.ts'
import { loadRoomEnvironment } from './room-environment.ts'
import { createRotateRing, placeRotateRing, rotationOnFloor } from './rotate-ring.ts'
import { EDGE_UNBOXING_ID, unboxingStoolSource } from '@store/shared'
import { tableModel } from './unboxing-table.ts'
import { loadModel, loadSource } from './model-cache.ts'
import { disposeRoomMaterials, roomMaterials } from './render-look.ts'
import type { RoomMaterials, RoomSurface } from './render-look.ts'
import { aimSun, buildRoom } from './room-builder.ts'
import { buildFacade3d } from './facade-3d.ts'
import { fixtureSceneMeshes, fixtureSelectionLine, pickVisibleFixture } from './fixture-scene.ts'
import { hitsVisibleFacade } from './facade-picking.ts'
import { ceilingAngle } from './ceiling-direction.ts'
import { buildCeiling } from './ceiling-3d.ts'
import { islandEdgingGeometry } from './island-platform.ts'
import { disposeGeometry, disposeTree, placeholderBox, surface, toVec3 } from './scene-geometry.ts'
import { signFaces, wallPicture } from './wall-picture.ts'
import { displayPanelBody } from './display-panel-body.ts'
import { modelArtworkFace } from './model-artwork.ts'
import { ledMesh } from './led-mesh.ts'
import { ScreenLoops } from './screen-loops.ts'
import { screenArtwork } from './screen-artwork.ts'
import { boundaryWallMesh } from './boundary-wall.ts'
import { matchContextFloor } from './context-floor.ts'
import { customLogoMesh } from './custom-logo.ts'
import { isCustomLogo, customLogoFootprint, DEFAULT_LOGO_TEXT } from '@store/shared'
import {
  SCENE_BACKGROUND,
  drawBackgroundComposition,
  loadBackgroundPhoto,
} from './background-composite.ts'

// The GLB cache lives in model-cache.ts (one instance per page); re-exported for the callers.
export { loadSource }

export interface ViewPose {
  position: [number, number, number]
  target: [number, number, number]
  fovDeg: number
}

/** White model, or the material look of the renders (same scene, other materials). */
export type Look = 'white' | 'material'
type ShotView = Pick<Camera, 'position' | 'target' | 'fovDeg'>
type HardscapeHit = { kind: 'facade' | 'ceiling'; id?: never } | { kind: 'fixture'; id: string }

export interface SceneHandlers {
  onSelectFacade?: (() => void) | undefined
  onSelectCeiling?: (() => void) | undefined
  onSelectFixture?: ((id: string) => void) | undefined
  onSelect: (itemId: string | null) => void
  onFloorPlace?: ((point: Point | null, gesture?: { snap: boolean }) => void) | undefined
  /**
   * `group` is the same for every move of one drag; `snap` is off while Alt is held. Without
   * it the props cannot be dragged (read-only views).
   */
  onMove?: (
    itemId: string,
    cx: number,
    cz: number,
    gesture: { group: string; snap: boolean },
  ) => void
  /**
   * A LOGO dragged by a corner of its front (see scaleFromCorner): its new scale, centre and
   * bottom height. Without it the corners do nothing.
   */
  onResize?: (
    itemId: string,
    placement: {
      scale: number
      cx: number
      cz: number
      elevation: number
      size?: { w: number; h: number }
    },
    gesture: { group: string },
  ) => void
  /**
   * The selected prop turned by its rotation ring: the angle the pointer points it at; `snap`
   * is off while Alt is held. Without it no ring is shown.
   */
  onRotate?: (itemId: string, rotation: number, gesture: { group: string; snap: boolean }) => void
}

export interface LoadStatus {
  loading: number
  /** Models that could not be loaded and are shown as boxes. */
  failed: string[]
}

interface PlacedItem {
  group: THREE.Group
  item: LayoutItem
  /** Rebuild when the model or the box size changes. */
  signature: string
  /** The white model (or box). */
  white: THREE.Group
  /** Fetch on a switch to white or when the preloaded material model fails. */
  deferredWhiteUrl: string | null
  /** The textured model for the material look, loaded the first time that look is used. */
  finishUrl: string | null
  stoolSource: Asset | undefined
  /** The light material copy (finish.glb), whose two-sided faces are marked already. */
  finishPrepared: boolean
  finish: THREE.Object3D | null
  finishState: 'none' | 'loading' | 'ready' | 'failed'
  /** Invisible box over the footprint: what a click hits (cheap whatever the model). */
  hit: THREE.Mesh
  /** A LOGO's model size at scale 1, for resizing by its corners; null for other props. */
  model: ModelSize | null
  releaseArtwork: (() => void) | null
}

/** Screen pixels within which the pointer is on a LOGO corner. */
const CORNER_PX = 12
/** Size of the corner grips drawn on the selected LOGO. */
const GRIP_M = 0.04

/** One unit box and one never-drawn material shared by every hit box. */
const HIT_BOX = new THREE.BoxGeometry(1, 1, 1)
const HIT_MATERIAL = new THREE.MeshBasicMaterial({ visible: false })

/**
 * The white model of one layout: floor, walls, obstacles and props, an orbit view, and 3D
 * dragging of props on the floor. Renders on demand only.
 */
export class WhiteScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(48, 1.5, 0.05, 300)
  readonly controls: OrbitControls

  private readonly canvas: HTMLCanvasElement
  private readonly compositionCanvas: HTMLCanvasElement | undefined
  private readonly viewportBackground = new THREE.Color(SCENE_BACKGROUND)
  private liveBackground: { background: RenderBackground; photo: HTMLImageElement } | null = null
  private pendingPhoto: { url: string; photo: Promise<HTMLImageElement> } | null = null
  private backgroundRevision = 0
  private readonly seams = new WallSeamLayer()
  setWallSeams(input: SeamInput | undefined, report: (message: string) => void) {
    this.seams.set(input, report)
    this.requestRender()
  }
  private hideBoundaryWalls = false
  private readonly room = new THREE.Group()
  private readonly facade = new THREE.Group()
  private facadeWalls: THREE.Mesh | null = null
  private replacesFacadeWalls = false
  private readonly ceiling = new THREE.Group()
  private ceilingSource: {
    space: Space
    shop: ShopType
    si: SiStyle
    angle: number
    facade: boolean
  } | null = null
  private readonly props = new THREE.Group()
  /** 空心隔板: boxes in the wall material. */
  private readonly fixtures = new THREE.Group()
  private fixtureDefinitions: readonly Fixture[] = []
  private readonly marks = new THREE.Group()
  /** Hit boxes of the props; picking tests these, not the models. */
  private readonly hits = new THREE.Group()
  onLiveFrame?: ((view: ViewPose, aspect: number) => void) | undefined
  private viewListener: ((pose: ViewPose) => void) | null = null
  private readonly sun = new THREE.DirectionalLight('#fff4e8', 1.6)
  private readonly items = new Map<string, PlacedItem>()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly failed = new Set<string>()
  private readonly raycaster = new THREE.Raycaster()
  private readonly floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private handlers: SceneHandlers | null = null
  private statusListener: ((status: LoadStatus) => void) | null = null
  private drag: { id: string; dx: number; dz: number; group: string; plane: THREE.Plane } | null =
    null
  private hardscapePress: {
    pointerId: number
    x: number
    y: number
    hit: HardscapeHit
  } | null = null
  /** A LOGO corner being dragged: the LOGO when the drag began and the plane of its front. */
  private cornerDrag: {
    start: LayoutItem
    model: ModelSize
    corner: Corner
    plane: THREE.Plane
    group: string
  } | null = null
  /** The ring round the selected prop (see rotate-ring.ts), and a turn being dragged on it. */
  private ring: THREE.Group | null = null
  private turnDrag: { id: string; centre: [number, number]; group: string } | null = null
  private readonly screenLoops: ScreenLoops
  private frame = 0
  private disposed = false
  private look: Look = 'white'
  private displayLook: Look = 'white'
  private captureLook: Look | null = null
  private captureQueue: Promise<void> = Promise.resolve()
  private readonly environmentReady: Promise<void>
  private siStyle: SiStyle = 'SI1.0'
  private shopType: ShopType = 'side_hall'
  private space: Space | null = null
  private readonly roomWhite = surface()
  /** Material-look room materials of the current room, per SI style (the floor follows the room). */
  private readonly roomLooks = new Map<SiStyle, RoomMaterials>()
  /** Textured models with adjusted finishes; per scene because metals use its environment. */
  private readonly finishes = new Map<string, Promise<THREE.Object3D>>()
  private placementFinishUrl: string | null = null
  private readonly finishedMaterials = new Map<THREE.Material, THREE.Material>()
  /** Front-side-only copies of finished materials, for the two sides of SketchUp faces. */
  private readonly frontMaterials = new Map<THREE.Material, THREE.Material>()

  constructor(canvas: HTMLCanvasElement, compositionCanvas?: HTMLCanvasElement) {
    this.canvas = canvas
    this.screenLoops = new ScreenLoops(canvas, this.requestRender)
    this.compositionCanvas = compositionCanvas
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    // PCFSoftShadowMap was removed from three.js; it already fell back to PCFShadowMap.
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    // Shadows depend on the scene, not the camera: recompute them only when something moves.
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.82

    this.scene.background = new THREE.Color(SCENE_BACKGROUND)
    this.scene.environmentIntensity = 0.25
    // Direct light can paint the first frame while the precomputed reflections load.
    this.environmentReady = loadRoomEnvironment()
      .then((texture) => {
        if (this.disposed) {
          texture.dispose()
          return
        }
        this.scene.environment = texture
        this.requestRender()
      })
      .catch(() => {
        // Direct light remains usable if the static texture can't be fetched.
      })
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#7b7770', 1.1))
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.00015
    this.sun.shadow.normalBias = 0.025
    this.scene.add(
      this.sun,
      this.sun.target,
      this.seams.group,
      this.room,
      this.facade,
      this.ceiling,
      this.fixtures,
      this.props,
      this.marks,
      this.hits,
    )

    // Registered before OrbitControls so a press on a prop can switch orbiting off first.
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerCancel)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.maxPolarAngle = Math.PI * 0.7
    this.controls.addEventListener('change', this.requestRender)
    this.controls.addEventListener('end', () => this.viewListener?.(this.currentView()))
  }

  setHandlers(handlers: SceneHandlers | null) {
    if (Boolean(this.handlers?.onFloorPlace) !== Boolean(handlers?.onFloorPlace)) {
      this.canvas.style.cursor = handlers?.onFloorPlace ? 'crosshair' : ''
    }
    this.handlers = handlers
  }

  /** Told the view whenever the user finishes orbiting, panning or zooming. */
  onView(listener: ((pose: ViewPose) => void) | null) {
    this.viewListener = listener
  }

  onStatus(listener: ((status: LoadStatus) => void) | null) {
    this.statusListener = listener
    this.emitStatus()
  }

  /** Floor, walls and obstacles; also re-aims the sun and, on first use, the view. */
  setRoom(space: Space, shopType: ShopType, resetView: boolean, layout?: Layout) {
    if (this.space === space && this.shopType === shopType && !resetView) return
    this.room.children.forEach(disposeGeometry)
    this.room.clear()
    this.facadeWalls = null
    this.replacesFacadeWalls = false
    this.roomLooks.forEach(disposeRoomMaterials)
    this.roomLooks.clear()
    this.shopType = shopType
    this.space = space

    buildRoom(this.room, space, shopType, this.roomWhite)
    aimSun(this.sun, space)

    if (resetView) {
      const [front] = defaultCameras(space, shopType, layout)
      if (front) this.showView(front)
    }
    this.paintRoom()
    this.sceneChanged()
  }

  setFacade(space: Space, shopType: ShopType, siStyle: SiStyle, market: Market) {
    this.facade.children.forEach(disposeTree)
    this.facade.clear()
    const model =
      space.facade && supportsFacade(shopType, facadeKind(space.facade))
        ? buildFacade3d(space, siStyle, market, shopType)
        : null
    if (model) this.facade.add(model)
    if (this.facadeWalls) {
      this.room.remove(this.facadeWalls)
      this.facadeWalls.geometry.dispose()
      this.facadeWalls = null
    }
    const walls = model ? facadeWallSpace(space, shopType) : space
    this.replacesFacadeWalls = walls !== space
    if (this.replacesFacadeWalls) {
      const material = this.roomLooks.get(siStyle)?.wall ?? this.roomWhite
      this.facadeWalls = boundaryWallMesh(walls, shopType, material)
      if (this.facadeWalls) this.room.add(this.facadeWalls)
    }
    this.applyFacadeVisibility(this.facade.visible)
    this.sceneChanged()
  }

  setCeiling(
    space: Space,
    shopType: ShopType,
    siStyle: SiStyle,
    visible: boolean,
    items: readonly LayoutItem[] = [],
    facade = true,
  ) {
    const source = this.ceilingSource
    const angle = ceilingAngle(space, items)
    if (
      source &&
      (source.space !== space ||
        source.shop !== shopType ||
        source.si !== siStyle ||
        source.angle !== angle ||
        source.facade !== facade)
    ) {
      this.disposeCeiling()
      this.ceilingSource = null
    }
    if (visible && !this.ceilingSource) {
      this.ceiling.add(buildCeiling(space, shopType, siStyle, items, facade))
      this.ceilingSource = { space, shop: shopType, si: siStyle, angle, facade }
    }
    this.ceiling.visible = visible
    if (visible || source) this.requestRender()
  }

  private disposeCeiling() {
    this.ceiling.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose()
    })
    this.ceiling.children.forEach(disposeTree)
    this.ceiling.clear()
  }

  private applyFacadeVisibility(visible: boolean) {
    this.facade.visible = visible
    for (const mesh of this.room.children) {
      if (mesh.userData['boundaryWall']) {
        mesh.visible = mesh === this.facadeWalls ? visible : !visible || !this.replacesFacadeWalls
      }
    }
  }

  setFacadeVisible(visible: boolean) {
    this.applyFacadeVisibility(visible)
    this.sceneChanged()
  }

  /** White, or the material look; the props follow, loading textured models when needed. */
  setLook(look: Look, siStyle: SiStyle) {
    this.displayLook = look
    this.siStyle = siStyle
    this.applyLook(this.captureLook ?? look)
  }

  private applyLook(look: Look) {
    this.look = look
    this.seams.group.visible = look === 'material'
    this.paintRoom()
    for (const placed of this.items.values()) {
      if (look === 'material') this.loadFinish(placed)
      else this.loadDeferredWhite(placed)
      this.showLook(placed)
    }
    this.sceneChanged()
  }

  private paintRoom() {
    let materials: RoomMaterials | undefined
    if (this.space) {
      materials = this.roomLooks.get(this.siStyle)
      if (!materials) {
        materials = roomMaterials(this.siStyle, this.shopType, this.space)
        this.roomLooks.set(this.siStyle, materials)
      }
    }
    const floor = materials && (this.look === 'white' ? materials.floorWhite : materials.floor)
    for (const mesh of [...this.room.children, ...this.fixtures.children]) {
      const surfaceName = mesh.userData['surface'] as RoomSurface | undefined
      if (mesh instanceof THREE.Mesh && surfaceName) {
        if (mesh.userData['contextFloor']) {
          if (floor && mesh.material instanceof THREE.MeshStandardMaterial)
            matchContextFloor(mesh.material, floor)
          continue
        }
        if (
          surfaceName === 'edging' &&
          this.space &&
          mesh.userData['edgingStyle'] !== this.siStyle
        ) {
          disposeGeometry(mesh)
          mesh.geometry = islandEdgingGeometry(this.space.boundary, this.siStyle)
          mesh.userData['edgingStyle'] = this.siStyle
        }
        if (surfaceName === 'floor' && floor) mesh.material = floor
        else if (mesh.userData['boundaryWall'] && materials) mesh.material = materials.wall
        else if (surfaceName === 'partition' && materials)
          mesh.material =
            mesh.userData['wallBaseFinish'] === 'matte_white_gypsum'
              ? materials.gypsum
              : materials.partition
        else if (materials && (surfaceName === 'edging' || this.look === 'material'))
          mesh.material = materials[surfaceName]
        else mesh.material = this.roomWhite
      }
    }
  }

  /** The textured model shows in the material look once it has loaded; otherwise the white. */
  private showLook(placed: PlacedItem) {
    const textured = this.look === 'material' && placed.finish !== null
    placed.white.visible = !textured
    if (placed.finish) placed.finish.visible = textured
  }

  /** Start the selected floor prop's material load while the user is choosing its position. */
  preparePlacement(asset: Asset, market: Market) {
    const url = asset.finishGlb?.url
    if (!url || (asset.market && asset.market !== market)) return
    this.placementFinishUrl = url
    void this.finished(url, true).catch(() => {
      if (this.placementFinishUrl === url) this.placementFinishUrl = null
    })
  }

  /** Brings the props in line with the layout; models load in the background. */
  setItems(
    items: readonly LayoutItem[],
    assets: ReadonlyMap<string, Asset>,
    market: Market = 'domestic',
  ) {
    const seen = new Set<string>()
    for (const item of items) {
      seen.add(item.id)
      const catalogued = item.assetId ? assets.get(item.assetId) : undefined
      const art = isWallArt(item)
      const custom = isCustomLogo(item)
      const mount = itemMount(item)
      const panel = isDisplayPanel(item)
      const artwork = supportsModelArtwork(item) ? item.artwork : null
      const lightboxProduct = art && !artwork ? item.lightboxProduct : undefined
      const adjustableScreen = item.function === 'screen' && advertisingScreenName(catalogued?.id)
      // A built-in screen or light box is only its picture on the wall face (wall-picture.ts).
      const picture =
        !custom && (panel || mount === 'embedded')
          ? {
              url: art
                ? (catalogued?.productImage?.url ?? null)
                : (catalogued?.preview?.url ?? null),
              front: art ? ('+Z' as const) : (catalogued?.front ?? null),
              screenModelUrl:
                item.function === 'screen'
                  ? (catalogued?.finishGlb?.url ?? catalogued?.glb?.url ?? null)
                  : null,
              portrait: Boolean(adjustableScreen && catalogued && item.h > catalogued.footprint.h),
            }
          : null
      const asset = !art && !picture && item.assetId && !item.placeholder ? catalogued : undefined
      // A LOGO in the other market's version (影石Insta360 ⇄ Insta360): one file for both looks.
      const parentId = unboxingStoolSource(asset?.id)
      const source = parentId ? assets.get(parentId) : asset
      const stoolSource =
        asset?.id === EDGE_UNBOXING_ID && !item.hideStools
          ? assets.get('asset-16469753')
          : undefined
      const marketUrl =
        asset?.market && asset.market !== market ? (asset.otherMarketGlb?.url ?? null) : null
      // The light white-model copy when there is one (see pnpm catalog:white).
      const url = marketUrl ?? source?.whiteGlb?.url ?? source?.glb?.url ?? null
      // The light material copy when there is one (see pnpm catalog:finish).
      const finishUrl = marketUrl ?? source?.finishGlb?.url ?? source?.glb?.url ?? null
      const suspension = mount === 'ceiling' ? `:${item.elevation}:${this.space?.height}` : ''
      const baseSignature = item.led
        ? JSON.stringify([item.led, item.h, item.cx, item.cz])
        : custom
          ? `logo:${item.logoText ?? DEFAULT_LOGO_TEXT}:${item.w}:${item.d}:${item.h}:${item.rotation}`
          : picture
            ? `picture:${picture.url}:${picture.front}:${picture.screenModelUrl}:${item.w}:${item.d}:${item.h}:${item.rotation}:${mount}${suspension}`
            : url
              ? `${url}|${finishUrl}`
              : `box:${item.w}:${item.d}:${item.h}`
      const signature = `${item.hideStools ? 'hidden' : ''}|${stoolSource?.whiteGlb?.url ?? ''}|${stoolSource?.finishGlb?.url ?? ''}|${stoolSource?.glb?.url ?? ''}|${parentId ?? ''}|${baseSignature}|${artwork?.fileId ?? ''}|${artwork?.fit ?? ''}|${lightboxProduct ? `${market}:${lightboxProduct}` : ''}`
      let placed = this.items.get(item.id)
      if (!placed || placed.signature !== signature) {
        if (placed) this.removeItem(item.id)
        placed = {
          group: new THREE.Group(),
          item,
          signature,
          white: new THREE.Group(),
          deferredWhiteUrl:
            this.look === 'material' && finishUrl && finishUrl === this.placementFinishUrl
              ? url
              : null,
          finishUrl,
          stoolSource,
          finishPrepared: Boolean(source?.finishGlb),
          finish: null,
          finishState: 'none',
          hit: new THREE.Mesh(HIT_BOX, HIT_MATERIAL),
          model: null,
          releaseArtwork: null,
        }
        placed.hit.userData['itemId'] = item.id
        this.hits.add(placed.hit)
        placed.group.userData['itemId'] = item.id
        placed.group.add(placed.white)
        this.props.add(placed.group)
        this.items.set(item.id, placed)
        if (item.led) {
          const led = ledMesh(item, this.screenLoops)
          placed.hit.geometry = led.base.geometry
          placed.white.add(led.base)
          placed.releaseArtwork = led.dispose
          if (led.loaded) {
            const target = placed
            const load = led.loaded
              .catch(() => {
                if (this.items.get(item.id) === target) this.failed.add(item.id)
              })
              .finally(() => {
                this.pending.delete(load)
                this.emitStatus()
                this.sceneChanged()
              })
            this.pending.add(load)
            this.emitStatus()
          }
        } else if (custom) {
          const target = placed
          const load = customLogoMesh(item)
            .then((mesh) => {
              if (this.items.get(item.id) !== target || this.disposed) {
                disposeTree(mesh)
                return
              }
              target.white.add(mesh)
            })
            .catch(() => {
              if (this.items.get(item.id) !== target || this.disposed) return
              this.failed.add(item.id)
              target.white.add(placeholderBox(item))
            })
            .finally(() => {
              this.pending.delete(load)
              this.emitStatus()
              this.sceneChanged()
            })
          this.pending.add(load)
          this.emitStatus()
        } else if (picture) {
          const { plane, loaded, dispose } = wallPicture(
            item,
            picture.front,
            picture.url,
            picture.screenModelUrl,
            picture.portrait,
            artwork,
            lightboxProduct,
            market,
          )
          const releaseLoop =
            adjustableScreen && !artwork && !item.placeholder ? this.screenLoops.add(plane) : null
          placed.releaseArtwork = () => {
            releaseLoop?.()
            dispose()
          }
          if (panel)
            placed.white.add(displayPanelBody(item, picture.front, this.space?.height ?? 0))
          placed.white.add(plane)
          if (picture.url || picture.screenModelUrl || artwork || lightboxProduct) {
            const target = placed
            const load = loaded
              .catch(() => {
                if (this.items.get(item.id) === target) this.failed.add(item.id)
              })
              .finally(() => {
                this.pending.delete(load)
                this.emitStatus()
                this.sceneChanged()
              })
            this.pending.add(load)
            this.emitStatus()
          }
        } else {
          if (!placed.deferredWhiteUrl) this.fill(placed, url)
          if (artwork && (finishUrl || url)) {
            const target = placed
            const load = loadSource((finishUrl ?? url)!)
              .then(async (source) => {
                if (this.items.get(item.id) !== target || this.disposed) return
                const face = screenArtwork(source.scene, catalogued?.front ?? null)
                if (!face) throw new Error('未找到电子水牌画面')
                const replacement = modelArtworkFace(
                  artwork,
                  catalogued?.front ?? null,
                  face.bounds,
                )
                target.releaseArtwork = replacement.dispose
                target.group.add(replacement.plane)
                await replacement.loaded
              })
              .catch(() => {
                if (this.items.get(item.id) === target) this.failed.add(item.id)
              })
              .finally(() => {
                this.pending.delete(load)
                this.emitStatus()
                this.sceneChanged()
              })
            this.pending.add(load)
          }
        }
        // A sign still without a web model shows its preview on both faces (双面侧招).
        if (!picture && !url && catalogued?.standardName.includes('侧招') && catalogued.preview)
          placed.white.add(signFaces(item, catalogued.preview.url, () => this.requestRender()))
        if (this.look === 'material') this.loadFinish(placed)
      }
      placed.item = item
      placed.model = custom
        ? customLogoFootprint(item.logoText ?? DEFAULT_LOGO_TEXT)
        : art
          ? wallArtSize(item)
          : item.function === 'signage' && catalogued
            ? catalogued.footprint
            : null
      const group = placed.group
      // Wall and ceiling pieces hang at their height above the floor.
      const elevation = itemElevation(item)
      // The model is centred on the whole of it, which may reach beyond the item (a 开箱桌's
      // stools on one side): the hit box and marks keep to the item.
      // GLB 的原点固定，不能跟随配凳的占位范围移动。
      const { cx, cz, w, d, rotation } = item
      const model = modelBox({ cx, cz, w, d, rotation }, url ? asset : undefined)
      group.position.set(model.cx, elevation, model.cz)
      // A box already has the footprint at its nearest quarter turn and turns only by the tilt
      // beyond it; a model turns by the whole rotation (legacy: +Z front → −X at 90°).
      group.rotation.y = ((url || custom ? -item.rotation : -itemTilt(item)) * Math.PI) / 180
      // A LOGO resized in the properties panel (scale) shows at that size, like its plan symbol;
      // a placeholder box is drawn at the item's size already.
      group.scale.setScalar(url ? (item.scale ?? 1) : 1)
      // The footprint is already at its nearest quarter turn (w × d on the plan): a box turns
      // only by the tilt beyond it.
      if (item.led) {
        placed.hit.scale.setScalar(1)
        placed.hit.rotation.set(0, 0, 0)
        placed.hit.position.copy(group.position)
        continue
      }
      placed.hit.scale.set(item.w, item.h, item.d)
      placed.hit.rotation.y = (-itemTilt(item) * Math.PI) / 180
      placed.hit.position.set(item.cx, elevation + item.h / 2, item.cz)
    }
    for (const id of [...this.items.keys()]) if (!seen.has(id)) this.removeItem(id)
    this.sceneChanged()
  }

  /** Wall bases retain the cabinet niches and are painted per fixture. */
  setFixtures(fixtures: readonly Fixture[], items: readonly LayoutItem[]) {
    this.fixtures.children.forEach(disposeGeometry)
    this.fixtures.clear()
    this.fixtureDefinitions = fixtures
    for (const mesh of fixtureSceneMeshes(fixtures, items, this.roomWhite)) this.fixtures.add(mesh)
    this.paintRoom()
    this.sceneChanged()
  }

  /** Floor marks under the selected prop and props with errors. */
  setMarks(selectedId: string | null, flagged: ReadonlySet<string>) {
    this.marks.children.forEach(disposeTree)
    this.marks.clear()
    this.ring = null
    const selectedFixture = this.fixtureDefinitions.find((fixture) => fixture.id === selectedId)
    if (selectedFixture) this.marks.add(fixtureSelectionLine(selectedFixture))
    for (const { item, model } of this.items.values()) {
      const selected = item.id === selectedId
      // The selected LOGO shows grips on the corners of its front: drag one to resize.
      if (selected && model && this.handlers?.onResize && !item.locked) {
        for (const { at } of frontCorners(item, model)) {
          const grip = new THREE.Mesh(
            new THREE.BoxGeometry(GRIP_M, GRIP_M, GRIP_M),
            new THREE.MeshBasicMaterial({ color: '#111111', depthTest: false }),
          )
          grip.renderOrder = 10
          grip.position.set(...at)
          this.marks.add(grip)
        }
      }
      // The selected prop on the floor or ceiling shows its rotation ring (a wall piece takes
      // its angle from the wall).
      if (
        selected &&
        this.handlers?.onRotate &&
        !item.locked &&
        itemMount(item) !== 'wall' &&
        itemMount(item) !== 'embedded'
      ) {
        const ring = createRotateRing(item)
        placeRotateRing(ring, item)
        this.marks.add(ring)
        this.ring = ring
      }
      if (!selected && !flagged.has(item.id)) continue
      const mark = new THREE.Mesh(
        new THREE.PlaneGeometry(item.w + 0.08, item.d + 0.08),
        new THREE.MeshBasicMaterial({
          color: flagged.has(item.id) ? '#b00020' : '#111111',
          transparent: true,
          opacity: selected ? 0.35 : 0.25,
          depthWrite: false,
        }),
      )
      // Flat on the floor, turned by the tilt beyond the nearest quarter turn.
      mark.rotation.set(-Math.PI / 2, 0, (-itemTilt(item) * Math.PI) / 180)
      mark.position.set(item.cx, 0.003, item.cz)
      this.marks.add(mark)
    }
    this.requestRender()
  }

  showView(view: ShotView) {
    this.camera.position.set(...view.position)
    this.camera.fov = view.fovDeg
    this.camera.updateProjectionMatrix()
    this.controls.target.set(...view.target)
    this.controls.update()
    this.requestRender()
  }

  currentView(): ViewPose {
    return {
      position: toVec3(this.camera.position),
      target: toVec3(this.controls.target),
      fovDeg: Math.round(this.camera.fov * 10) / 10,
    }
  }

  /** Resolves once every model that is loading now has arrived (or failed). */
  async whenLoaded(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending])
  }

  private photoFor(url: string): Promise<HTMLImageElement> {
    if (this.liveBackground?.background.image.url === url) {
      return Promise.resolve(this.liveBackground.photo)
    }
    if (this.pendingPhoto?.url === url) return this.pendingPhoto.photo
    const photo = loadBackgroundPhoto(url).finally(() => {
      if (this.pendingPhoto?.photo === photo) this.pendingPhoto = null
    })
    this.pendingPhoto = { url, photo }
    return photo
  }

  /** Keep the last decoded preview visible until the replacement is ready. */
  async setBackground(background: RenderBackground | null): Promise<void> {
    const revision = ++this.backgroundRevision
    if (!background) {
      this.liveBackground = null
      this.requestRender()
      return
    }
    const photo = await this.photoFor(background.image.url)
    if (this.disposed || this.backgroundRevision !== revision) return
    this.liveBackground = { background, photo }
    this.requestRender()
  }

  setHideBoundaryWalls(hide: boolean) {
    this.hideBoundaryWalls = hide
    this.requestRender()
  }

  /**
   * Renders views to PNG data URLs at a fixed size, one view per task so the page stays
   * responsive. Within a task the canvas is resized, drawn, read and restored, so the on-screen
   * view never flickers. Returns fewer images if the scene is disposed meanwhile.
   */
  renderViews(
    views: readonly ShotView[],
    width: number,
    height: number,
    look: Look = this.displayLook,
    backgrounds?: readonly (RenderBackground | null | undefined)[],
  ): Promise<string[]> {
    // Capture and camera thumbnails share one renderer and may request different looks.
    const captures = this.captureQueue.then(async () => {
      if (this.disposed) return []
      this.captureLook = look
      try {
        if (look !== this.look) this.applyLook(look)
        await this.environmentReady
        await this.whenLoaded()
        if (look === 'material') this.seams.flush(true)
        return await this.shoot(views, width, height, backgrounds)
      } finally {
        this.captureLook = null
        if (!this.disposed && this.look !== this.displayLook) this.applyLook(this.displayLook)
      }
    })
    this.captureQueue = captures.then(
      () => undefined,
      () => undefined,
    )
    return captures
  }

  private async shoot(
    views: readonly ShotView[],
    width: number,
    height: number,
    backgrounds?: readonly (RenderBackground | null | undefined)[],
  ): Promise<string[]> {
    const shot = new THREE.PerspectiveCamera(48, width / height, 0.05, 300)
    const images: string[] = []
    let output: HTMLCanvasElement | null = null
    for (const [index, view] of views.entries()) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (this.disposed) break
      const background = backgrounds?.[index]
      const photo = background ? await this.photoFor(background.image.url) : null
      if (this.disposed) break
      const size = this.renderer.getSize(new THREE.Vector2())
      const ratio = this.renderer.getPixelRatio()
      const facadeVisible = this.facade.visible
      try {
        this.applyFacadeVisibility(true)
        this.renderer.setPixelRatio(1)
        this.renderer.setSize(width, height, false)
        shot.position.set(...view.position)
        shot.fov = view.fovDeg
        shot.updateProjectionMatrix()
        if (background) {
          // Match the editor's orbit limit for stored near-horizontal views, including 入口方向.
          const target = new THREE.Vector3(...view.target)
          const orbit = new THREE.Spherical().setFromVector3(shot.position.clone().sub(target))
          if (orbit.phi > this.controls.maxPolarAngle) {
            orbit.phi = this.controls.maxPolarAngle
            shot.position.setFromSpherical(orbit).add(target)
          }
        }
        shot.lookAt(...view.target)
        if (background && photo) {
          if (!output) {
            output = document.createElement('canvas')
            output.width = width
            output.height = height
          }
          const context = output.getContext('2d')
          if (!context) throw new Error('浏览器无法合成背景图片')
          this.renderLayer(shot, {
            transparent: true,
            hideWalls: !background.showTransparentWalls,
            hideFloor: background.showFloor === false,
            hideMarks: true,
          })
          drawBackgroundComposition(context, background, photo, this.canvas)
          images.push(output.toDataURL('image/png'))
        } else {
          this.renderer.render(this.scene, shot)
          images.push(this.canvas.toDataURL('image/png'))
        }
      } finally {
        this.applyFacadeVisibility(facadeVisible)
        this.renderer.setPixelRatio(ratio)
        this.renderer.setSize(size.x, size.y, false)
        this.renderLive()
      }
    }
    return images
  }

  private renderLayer(
    camera: THREE.Camera,
    options: {
      transparent?: boolean
      hideWalls: boolean
      hideFloor?: boolean
      hideMarks?: boolean
    },
  ) {
    const originalBackground = this.scene.background
    const clearAlpha = this.renderer.getClearAlpha()
    const marksVisible = this.marks.visible
    const hiddenSurfaces = this.room.children.filter(
      (object) =>
        object.visible &&
        ((options.hideWalls && object.userData['boundaryWall']) ||
          (options.hideFloor &&
            ['floor', 'edging'].includes(object.userData['surface'] as string))),
    )
    if (options.hideWalls && this.seams.boundary.visible) hiddenSurfaces.push(this.seams.boundary)
    const hiddenCasters = hiddenSurfaces.some((surface) => surface.castShadow)
    try {
      for (const surface of hiddenSurfaces) surface.visible = false
      if (hiddenCasters) this.renderer.shadowMap.needsUpdate = true
      if (options.hideMarks) this.marks.visible = false
      if (options.transparent) {
        this.scene.background = null
        this.renderer.setClearAlpha(0)
      }
      this.renderer.render(this.scene, camera)
    } finally {
      for (const surface of hiddenSurfaces) surface.visible = true
      if (hiddenCasters) this.renderer.shadowMap.needsUpdate = true
      this.marks.visible = marksVisible
      if (options.transparent) {
        this.scene.background = originalBackground
        this.renderer.setClearAlpha(clearAlpha)
      }
    }
  }

  setViewportBackground(color: string) {
    this.viewportBackground.set(color || SCENE_BACKGROUND)
    this.requestRender()
  }

  /** The interface background never replaces the capture or photo-composite background. */
  private renderViewport(hideWalls: boolean) {
    const original = this.scene.background
    this.scene.background = this.viewportBackground
    try {
      if (hideWalls) this.renderLayer(this.camera, { hideWalls: true })
      else this.renderer.render(this.scene, this.camera)
    } finally {
      this.scene.background = original
    }
  }

  private renderLive() {
    this.seams.flush()
    this.onLiveFrame?.(this.currentView(), this.camera.aspect)
    const output = this.compositionCanvas
    if (!output || !this.liveBackground) {
      if (output) output.style.visibility = 'hidden'
      this.renderViewport(this.hideBoundaryWalls)
      return
    }
    const { background, photo } = this.liveBackground
    const { width, height } = this.canvas
    if (output.width !== width) output.width = width
    if (output.height !== height) output.height = height
    const context = output.getContext('2d')
    if (!context) {
      output.style.visibility = 'hidden'
      this.renderViewport(false)
      return
    }
    this.renderLayer(this.camera, {
      transparent: true,
      hideWalls: !background.showTransparentWalls,
      hideFloor: background.showFloor === false,
    })
    drawBackgroundComposition(context, background, photo, this.canvas)
    output.style.visibility = 'visible'
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.requestRender()
  }

  /** Content moved, appeared or vanished: shadows must be recomputed on the next frame. */
  private sceneChanged() {
    this.renderer.shadowMap.needsUpdate = true
    this.requestRender()
  }

  // Three rebuilds GPU state on restoration, but this scene only draws on demand.
  private readonly onContextRestored = () => this.sceneChanged()

  readonly requestRender = () => {
    if (this.frame || this.disposed) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.screenLoops.draw(this.camera, () => this.renderLive())
    })
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.controls.dispose()
    this.onLiveFrame = undefined
    this.viewListener = null
    for (const id of [...this.items.keys()]) this.removeItem(id)
    this.room.children.forEach(disposeGeometry)
    this.facade.children.forEach(disposeTree)
    this.disposeCeiling()
    this.seams.dispose()
    this.roomWhite.dispose()
    this.roomLooks.forEach(disposeRoomMaterials)
    // Finished materials are clones; their textures belong to the shared model cache.
    this.finishedMaterials.forEach((material) => material.dispose())
    this.frontMaterials.forEach((material) => material.dispose())
    this.marks.children.forEach(disposeTree)
    this.scene.environment?.dispose()
    this.renderer.dispose()
    // Release the WebGL context once the canvas has really left the page; a disposed renderer keeps
    // it alive and the browser drops the oldest one after ~16. React StrictMode re-creates the
    // scene on the same, still attached canvas, which must keep its context.
    const gl = this.renderer.getContext()
    setTimeout(() => {
      if (!this.canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext()
    })
  }

  /**
   * Compiles the shaders of a model before it joins the scene, off the main thread where the browser
   * supports it (KHR_parallel_shader_compile); otherwise the first frame compiles them in one block.
   */
  private async prepare(object: THREE.Object3D): Promise<void> {
    try {
      await prepareModelTextures(this.renderer, object, () => this.disposed)
      await this.renderer.compileAsync(object, this.camera, this.scene)
    } catch {
      // Compiling up front is an optimisation only; the first render compiles what is missing.
    }
  }

  // ---- internals ----

  private fill(placed: PlacedItem, url: string | null) {
    if (!url) {
      placed.white.add(placeholderBox(placed.item))
      return
    }
    const load = loadModel(url)
      .then(async (model) => {
        if (this.items.get(placed.item.id) !== placed) return
        const copy = await tableModel(model, placed.item, async () => {
          const source = placed.stoolSource
          const stoolUrl = source?.whiteGlb?.url ?? source?.glb?.url
          return stoolUrl ? loadModel(stoolUrl) : null
        })
        await this.prepare(copy)
        if (this.items.get(placed.item.id) !== placed) return
        placed.white.add(copy)
        this.failed.delete(placed.item.id)
      })
      .catch(() => {
        if (this.items.get(placed.item.id) !== placed) return
        placed.white.add(placeholderBox(placed.item))
        this.failed.add(placed.item.id)
      })
      .finally(() => {
        this.pending.delete(load)
        this.emitStatus()
        this.sceneChanged()
      })
    this.pending.add(load)
    this.emitStatus()
  }

  private loadDeferredWhite(placed: PlacedItem) {
    const url = placed.deferredWhiteUrl
    if (!url) return
    placed.deferredWhiteUrl = null
    this.fill(placed, url)
  }

  /** Loads the textured model of a prop once; if it fails the white model stays in its place. */
  private loadFinish(placed: PlacedItem) {
    if (!placed.finishUrl || placed.finishState !== 'none') return
    placed.finishState = 'loading'
    const load = this.finished(placed.finishUrl, placed.finishPrepared)
      .then(async (model) => {
        if (this.items.get(placed.item.id) !== placed) return
        const finish = await tableModel(model, placed.item, async () => {
          const source = placed.stoolSource
          const stoolUrl = source?.finishGlb?.url ?? source?.glb?.url
          return stoolUrl ? this.finished(stoolUrl, Boolean(source?.finishGlb)) : null
        })
        if (this.items.get(placed.item.id) !== placed) return
        placed.finish = finish
        placed.finishState = 'ready'
        placed.group.add(placed.finish)
        this.showLook(placed)
      })
      .catch(() => {
        if (this.items.get(placed.item.id) !== placed) return
        placed.finishState = 'failed'
        this.loadDeferredWhite(placed)
      })
      .finally(() => {
        this.pending.delete(load)
        this.emitStatus()
        this.sceneChanged()
      })
    this.pending.add(load)
    this.emitStatus()
  }

  private finished(url: string, prepared: boolean): Promise<THREE.Object3D> {
    let model = this.finishes.get(url)
    if (!model) {
      model = Promise.all([loadSource(url), this.environmentReady]).then(async ([gltf]) => {
        if (this.disposed) throw new Error('三维视图已关闭')
        const finished = finishModel(
          gltf,
          prepared,
          this.scene.environment,
          this.finishedMaterials,
          (material) => this.frontSided(material),
        )
        await this.prepare(finished)
        return finished
      })
      model.catch(() => this.finishes.delete(url))
      this.finishes.set(url, model)
    }
    return model
  }

  private frontSided(material: THREE.Material): THREE.Material {
    let front = this.frontMaterials.get(material)
    if (!front) {
      front = material.clone()
      front.side = THREE.FrontSide
      this.frontMaterials.set(material, front)
    }
    return front
  }

  private removeItem(id: string) {
    const placed = this.items.get(id)
    if (!placed) return
    placed.releaseArtwork?.()
    // Keep shared model geometry and textures cached; free geometry and materials made here.
    placed.group.traverse((node) => {
      if (
        node.userData['placeholder'] ||
        node.userData['wallPicture'] ||
        node.userData['customLogo'] ||
        node.userData['displayPanelBody']
      )
        disposeTree(node)
    })
    this.props.remove(placed.group)
    this.hits.remove(placed.hit)
    this.items.delete(id)
    this.failed.delete(id)
  }

  private emitStatus() {
    this.statusListener?.({
      loading: this.pending.size,
      failed: [...this.failed].map((id) => this.items.get(id)?.item.name ?? id),
    })
  }

  private ray(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    return this.raycaster
  }

  private pick(event: PointerEvent): PlacedItem | null {
    // Boxes may have moved since the last frame.
    this.hits.updateMatrixWorld()
    for (const hit of this.ray(event).intersectObjects(this.hits.children, false)) {
      const id: unknown = hit.object.userData['itemId']
      if (typeof id === 'string') return this.items.get(id) ?? null
    }
    return null
  }

  private planePoint(event: PointerEvent, plane = this.floor): [number, number] | null {
    const point = this.ray(event).ray.intersectPlane(plane, new THREE.Vector3())
    return point ? [point.x, point.z] : null
  }

  /** The LOGO corner under the pointer (within CORNER_PX on screen), if any. */
  private cornerAt(event: PointerEvent): { placed: PlacedItem; corner: Corner } | null {
    if (!this.handlers?.onResize) return null
    const rect = this.canvas.getBoundingClientRect()
    let best: { placed: PlacedItem; corner: Corner; px: number } | null = null
    for (const placed of this.items.values()) {
      if (!placed.model || placed.item.locked) continue
      for (const { corner, at } of frontCorners(placed.item, placed.model)) {
        const p = new THREE.Vector3(...at).project(this.camera)
        if (p.z > 1) continue
        const x = ((p.x + 1) / 2) * rect.width + rect.left
        const y = ((1 - p.y) / 2) * rect.height + rect.top
        const px = Math.hypot(x - event.clientX, y - event.clientY)
        if (px <= CORNER_PX && (!best || px < best.px)) best = { placed, corner, px }
      }
    }
    return best
  }

  /** Starts resizing a LOGO by a corner; the pointer then moves on the plane of its front. */
  private startResize(event: PointerEvent): boolean {
    const hit = this.cornerAt(event)
    if (!hit || !hit.placed.model) return false
    const { item } = hit.placed
    const model = hit.placed.model
    const [fx, fz] = turnPoint(0, 1, item.rotation)
    const front = (model.d * (item.scale ?? 1)) / 2
    this.cornerDrag = {
      start: item,
      model,
      corner: hit.corner,
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(
        new THREE.Vector3(fx, 0, fz),
        new THREE.Vector3(item.cx + fx * front, 0, item.cz + fz * front),
      ),
      group: `resize3d:${item.id}:${event.timeStamp}`,
    }
    this.handlers?.onSelect(item.id)
    this.controls.enabled = false
    this.canvas.setPointerCapture(event.pointerId)
    return true
  }

  /** Whether the pointer is on the selected prop's rotation ring. */
  private onRing(event: PointerEvent): string | null {
    if (!this.ring || !this.handlers?.onRotate) return null
    this.ring.updateMatrixWorld(true)
    const hit = this.ray(event).intersectObjects(this.ring.children, false)[0]
    const id: unknown = hit?.object.userData['rotateRing']
    return typeof id === 'string' ? id : null
  }

  /** Starts turning the selected prop by its ring; the pointer then points it round. */
  private startTurn(event: PointerEvent): boolean {
    const id = this.onRing(event)
    const placed = id ? this.items.get(id) : undefined
    if (!placed) return false
    this.turnDrag = {
      id: placed.item.id,
      centre: [placed.item.cx, placed.item.cz],
      group: `turn3d:${placed.item.id}:${event.timeStamp}`,
    }
    this.controls.enabled = false
    this.canvas.setPointerCapture(event.pointerId)
    return true
  }

  private hardscapeAt(event: PointerEvent): HardscapeHit | null {
    const ray = this.ray(event)
    const blockers = [this.room, this.fixtures, this.hits]
    if (
      this.handlers?.onSelectCeiling &&
      hitsVisibleFacade(ray, this.ceiling, [...blockers, this.facade])
    )
      return { kind: 'ceiling' }
    if (
      this.handlers?.onSelectFacade &&
      hitsVisibleFacade(ray, this.facade, [...blockers, this.ceiling])
    )
      return { kind: 'facade' }
    if (!this.handlers?.onSelectFixture) return null
    const id = pickVisibleFixture(ray, this.fixtures, [
      this.room,
      this.facade,
      this.ceiling,
      this.hits,
    ])
    return id ? { kind: 'fixture', id } : null
  }

  private hardscapeClickDistance(event: PointerEvent) {
    const press = this.hardscapePress
    return press?.pointerId === event.pointerId
      ? Math.hypot(event.clientX - press.x, event.clientY - press.y)
      : Infinity
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    this.hardscapePress = null
    if (event.button !== 0) return
    if (this.handlers?.onFloorPlace) {
      event.stopImmediatePropagation()
      this.handlers.onFloorPlace(this.planePoint(event), { snap: !event.altKey })
      return
    }
    if (this.startResize(event)) return
    if (this.startTurn(event)) return
    const hit = event.isPrimary ? this.hardscapeAt(event) : null
    if (hit) {
      // Keep OrbitControls active so dragging from the shell still orbits.
      this.hardscapePress = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, hit }
      return
    }
    const placed = this.pick(event)
    this.handlers?.onSelect(placed?.item.id ?? null)
    if (!placed || placed.item.locked || !this.handlers?.onMove) return
    const { item } = placed
    const anchor = item.facadeMount
    // A ray through a high LOGO can point above the floor. Slide it on the face it is attached to.
    const plane =
      anchor && itemMount(item) === 'wall'
        ? new THREE.Plane().setFromNormalAndCoplanarPoint(
            new THREE.Vector3(anchor.outward[0], 0, anchor.outward[1]),
            new THREE.Vector3(item.cx, 0, item.cz),
          )
        : this.floor
    const point = this.planePoint(event, plane)
    if (!point) return
    this.drag = {
      id: placed.item.id,
      plane,
      dx: point[0] - placed.item.cx,
      dz: point[1] - placed.item.cz,
      group: `drag3d:${placed.item.id}:${event.timeStamp}`,
    }
    this.controls.enabled = false
    this.canvas.setPointerCapture(event.pointerId)
  }

  private readonly onPointerMove = (event: PointerEvent) => {
    if (
      this.hardscapePress?.pointerId === event.pointerId &&
      this.hardscapeClickDistance(event) > 5
    )
      this.hardscapePress = null
    if (this.handlers?.onFloorPlace) return
    if (this.turnDrag) {
      const { id, centre, group } = this.turnDrag
      const rotation = rotationOnFloor(this.ray(event).ray, centre)
      if (rotation !== null) this.handlers?.onRotate?.(id, rotation, { group, snap: !event.altKey })
      return
    }
    if (this.cornerDrag) {
      const { start, model, corner, plane, group } = this.cornerDrag
      const point = this.ray(event).ray.intersectPlane(plane, new THREE.Vector3())
      if (point) {
        const pointer = { plan: [point.x, point.z] as [number, number], y: point.y }
        const resized = isWallArt(start) ? wallArtFromCorner(start, corner, pointer) : null
        const placement = resized
          ? {
              scale: 1,
              cx: resized.cx,
              cz: resized.cz,
              elevation: resized.elevation,
              size: { w: resized.w, h: resized.h },
            }
          : scaleFromCorner(start, model, corner, {
              plan: [point.x, point.z],
              y: point.y,
            })
        this.handlers?.onResize?.(start.id, placement, { group })
      }
      return
    }
    if (!this.drag) {
      // A diagonal resize cursor over a LOGO corner.
      const hit = this.cornerAt(event)
      this.canvas.style.cursor = hit
        ? hit.corner.x === hit.corner.y
          ? 'nesw-resize'
          : 'nwse-resize'
        : this.onRing(event)
          ? 'grab'
          : ''
      return
    }
    const point = this.planePoint(event, this.drag.plane)
    if (point) {
      this.handlers?.onMove?.(this.drag.id, point[0] - this.drag.dx, point[1] - this.drag.dz, {
        group: this.drag.group,
        snap: !event.altKey,
      })
    }
  }

  private readonly onPointerUp = (event: PointerEvent) => {
    const press = this.hardscapeClickDistance(event) <= 5 ? this.hardscapePress?.hit : undefined
    this.hardscapePress = null
    this.endDrag()
    if (!press) return
    const hit = this.hardscapeAt(event)
    if (hit?.kind !== press.kind || hit.id !== press.id) return
    if (hit.kind === 'ceiling') this.handlers?.onSelectCeiling?.()
    else if (hit.kind === 'facade') this.handlers?.onSelectFacade?.()
    else if (hit.id) this.handlers?.onSelectFixture?.(hit.id)
  }

  private readonly onPointerCancel = () => {
    this.hardscapePress = null
    this.endDrag()
  }

  private endDrag() {
    if (!this.drag && !this.cornerDrag && !this.turnDrag) return
    this.drag = null
    this.cornerDrag = null
    this.turnDrag = null
    this.controls.enabled = true
  }
}
