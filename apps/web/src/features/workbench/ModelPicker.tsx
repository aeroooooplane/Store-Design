import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  advertisingScreenName,
  canSelectCatalogAsset,
  LEGACY_PORTRAIT_SCREENS,
  mToMm,
  isCustomLogo,
} from '@store/shared'
import type { Asset, ItemFunction, Market, SiStyle } from '@store/shared'
import { ItemFunctionIcon } from '../../components/StoreIcons.tsx'
import { SIGNAGE_OPTIONS, SIGNAGE_ORDER, SIGNAGE_THUMBNAILS } from './signage-options.ts'
import { SEATING_NAMES, SEATING_THUMBNAILS, seatingOrder } from './seating-options.ts'
import x6Thumbnail from './other-thumbnails/asset-90000606.webp?url'
import mm93Thumbnail from './other-thumbnails/asset-90000607.webp?url'
import customLogoThumbnail from './signage-thumbnails/custom-logo.svg?url'
import './model-picker-placement.css'

const OTHER_THUMBNAILS: Record<string, string> = {
  'asset-90000606': x6Thumbnail,
  'asset-90000607': mm93Thumbnail,
}

/**
 * The picker lists ten sections in the user's order (2026-12-03). The jump
 * icons above the list follow the same order. Function 'signage' is shown as two categories:
 * 灯箱 (the name says so) and 标识 (LOGO plates etc.). Side cabinets share 配件柜;
 * display stands share 中岛桌. 环境设施 (fire boxes, spotlights) are not placed by hand.
 */
const section = (
  key: string,
  fn: ItemFunction,
  label: string,
  match: (a: Asset) => boolean = (a) => a.function === fn,
) => ({ key, fn, label, match })
const SECTIONS: {
  key: string
  fn: ItemFunction
  label: string
  match: (a: Asset) => boolean
}[] = [
  section(
    'island_table',
    'island_table',
    '中岛桌',
    (a) => a.function === 'island_table' || a.function === 'display_stand',
  ),
  section('unboxing_table', 'unboxing_table', '开箱桌'),
  section('cashier', 'cashier', '收银'),
  section(
    'accessory_cabinet',
    'accessory_cabinet',
    '配件柜',
    (a) => a.function === 'accessory_cabinet' || a.function === 'side_cabinet',
  ),
  section('storage', 'storage', '储物柜'),
  section('seating', 'seating', '坐凳'),
  section('screen', 'screen', '屏幕'),
  section(
    'lightbox',
    'signage',
    '灯箱',
    (a) => a.function === 'signage' && a.name.includes('灯箱'),
  ),
  section(
    'signage',
    'signage',
    '标识',
    (a) => a.function === 'signage' && !a.name.includes('灯箱'),
  ),
  section('other', 'other', '其他'),
]

export interface PickableSection {
  /** Unique per section (灯箱 and 标识 share the model function 'signage'). */
  key: string
  fn: ItemFunction
  label: string
  assets: Asset[]
}

/** 环境设施 (fire boxes, spotlights) are part of the store, not props placed by hand. */
const PLACEABLE_CATEGORIES = new Set(['软装道具', '信息化物料', '品牌标识', '非标陈列'])

/** SI2.0 添加模型清单；目录记录和旧方案的型号引用继续保留。 */
const SI2_ACCESSORY_ORDER = ['asset-34327615', 'asset-36890994', 'asset-36887885', 'asset-15903179']
const SI2_OPTION_NAMES: Record<string, string> = {
  'asset-34327615': '1.2米配件柜',
  'asset-36890994': '2.4米配件柜（场景）',
  'asset-36887885': '2.4米配件柜（AVBU）',
  'asset-15903179': '3.6米配件柜',
  'asset-28192911': '1.8米配件边柜（无托盘）',
}

/**
 * The models a project may use: furniture of its own SI style, plus every model that is not tied
 * to a style. Retired models (模型选用表 删除) are left out. One section per category, in UI order.
 */
export function pickableSections(
  assets: readonly Asset[],
  si: SiStyle,
  market: Market = 'domestic',
): PickableSection[] {
  return SECTIONS.map(({ key, fn, label, match }) => ({
    key,
    fn,
    label,
    assets: assets
      .filter(
        (a) =>
          canSelectCatalogAsset(a) &&
          !LEGACY_PORTRAIT_SCREENS.has(a.id) &&
          (!advertisingScreenName(a.id) || a.id === 'asset-11479197') &&
          a.id !== 'asset-28034994' &&
          PLACEABLE_CATEGORIES.has(a.category) &&
          match(a) &&
          (si !== 'SI2.0' ||
            a.function !== 'accessory_cabinet' ||
            SI2_ACCESSORY_ORDER.includes(a.id)) &&
          (key !== 'signage' || Boolean(SIGNAGE_OPTIONS[a.id])) &&
          (a.category !== '软装道具' ||
            a.siFamily === si ||
            (a.function === 'signage' && a.standardName.startsWith('徕卡墙'))),
      )
      .map((asset) => {
        const name =
          SIGNAGE_OPTIONS[asset.id]?.[market] ??
          SEATING_NAMES[asset.id] ??
          (si === 'SI2.0' ? SI2_OPTION_NAMES[asset.id] : undefined) ??
          advertisingScreenName(asset.id)
        return name ? { ...asset, name } : asset
      })
      .sort((a, b) =>
        key === 'signage'
          ? SIGNAGE_ORDER.indexOf(a.id) - SIGNAGE_ORDER.indexOf(b.id)
          : si === 'SI2.0' && key === 'accessory_cabinet'
            ? (a.function === 'side_cabinet'
                ? SI2_ACCESSORY_ORDER.length
                : SI2_ACCESSORY_ORDER.indexOf(a.id)) -
                (b.function === 'side_cabinet'
                  ? SI2_ACCESSORY_ORDER.length
                  : SI2_ACCESSORY_ORDER.indexOf(b.id)) ||
              a.name.localeCompare(b.name, 'zh') ||
              a.id.localeCompare(b.id)
            : key === 'seating'
              ? seatingOrder(a.id, si) - seatingOrder(b.id, si) ||
                a.name.localeCompare(b.name, 'zh') ||
                a.id.localeCompare(b.id)
              : a.name.localeCompare(b.name, 'zh') || a.id.localeCompare(b.id),
      ),
  })).filter((section) => section.assets.length > 0)
}

/** Models that share a name in one section are told apart by their manual variant. */
function sharedNames(assets: readonly Asset[]): Set<string> {
  const seen = new Set<string>()
  const shared = new Set<string>()
  for (const a of assets) (seen.has(a.name) ? shared : seen).add(a.name)
  return shared
}

const size = (a: Asset) =>
  `${mToMm(a.footprint.w)} × ${mToMm(a.footprint.d)} × ${mToMm(a.footprint.h)} mm`

/** The card shows its picture at 56 × 42 CSS px; the API serves a 160 px WebP instead of the original. */
const thumbnailUrl = (url: string) => `${url}${url.includes('?') ? '&' : '?'}w=160`

interface ModelPickerProps {
  assets: readonly Asset[]
  siStyle: SiStyle
  market?: Market | undefined
  onPick: (asset: Asset) => void
  isPointPlaced?: ((asset: Asset) => boolean) | undefined
  pendingAssetId?: string | null | undefined
}

/** "添加模型": product pictures in one section per category, with jump icons on top. */
export function ModelPicker({
  assets,
  siStyle,
  market = 'domestic',
  onPick,
  isPointPlaced,
  pendingAssetId,
}: ModelPickerProps) {
  const [search, setSearch] = useState('')
  const [lastPicked, setLastPicked] = useState<string | null>(null)
  const query = useDeferredValue(search.trim())
  const sections = useMemo(() => {
    const all = pickableSections(assets, siStyle, market)
    if (!query) return all
    return all
      .map((s) => ({
        ...s,
        assets: s.assets.filter((a) =>
          `${a.id} ${a.name} ${a.standardName} ${a.variant}`.includes(query),
        ),
      }))
      .filter((s) => s.assets.length > 0)
  }, [assets, siStyle, market, query])
  const listRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string | null>(null)
  const current =
    active && sections.some((s) => s.key === active) ? active : (sections[0]?.key ?? null)
  // While a click is scrolling the list to its section, the scroll does not change the highlight:
  // the clicked icon stays lit even if the list stops short (first and last sections cannot reach
  // the top line). It lets go when the list stops moving or the user scrolls by hand.
  const target = useRef<{ key: string; timer: number } | null>(null)

  /** The section the list shows: the last one whose title has reached the top; at either end of the list, the first / last. */
  function sectionAtTop(root: HTMLDivElement): string | null {
    const heads = [...root.querySelectorAll<HTMLElement>('[data-section]')]
    if (heads.length === 0) return null
    if (root.scrollTop <= 1) return heads[0]?.dataset.section ?? null
    if (root.scrollTop + root.clientHeight >= root.scrollHeight - 1) {
      return heads[heads.length - 1]?.dataset.section ?? null
    }
    const line = root.getBoundingClientRect().top + 8
    let found = heads[0]
    for (const head of heads) {
      if (head.getBoundingClientRect().top <= line) found = head
      else break
    }
    return found?.dataset.section ?? null
  }

  // Scrolling the list lights the icon of the section at the top, unless a click is in charge.
  useEffect(() => {
    const root = listRef.current
    if (!root) return
    function onScroll() {
      if (!root) return
      const held = target.current
      if (held) {
        // Still scrolling towards the clicked section: keep the click's icon, release once the
        // list has been still for a moment.
        window.clearTimeout(held.timer)
        held.timer = window.setTimeout(() => {
          target.current = null
        }, 150)
        return
      }
      const key = sectionAtTop(root)
      if (key) setActive(key)
    }
    root.addEventListener('scroll', onScroll, { passive: true })
    // A wheel or touch by the user always takes over from a click.
    const release = () => {
      if (target.current) window.clearTimeout(target.current.timer)
      target.current = null
    }
    root.addEventListener('wheel', release, { passive: true })
    root.addEventListener('touchstart', release, { passive: true })
    return () => {
      root.removeEventListener('scroll', onScroll)
      root.removeEventListener('wheel', release)
      root.removeEventListener('touchstart', release)
      if (target.current) window.clearTimeout(target.current.timer)
      target.current = null
    }
  }, [sections])

  function jump(key: string) {
    const root = listRef.current
    if (target.current) window.clearTimeout(target.current.timer)
    setActive(key)
    // The section's own box tells where it starts: its title is sticky, so scrolling the title
    // into view would stop at the place where the sticky title happens to be pinned, not at the top
    // of the section (a section already scrolled past would land on its last rows).
    const section = root?.querySelector(`[data-section="${key}"]`)?.parentElement
    if (!root || !section) return
    const top =
      root.scrollTop + section.getBoundingClientRect().top - root.getBoundingClientRect().top
    // If the list is already there (e.g. the first section at the very top) no scroll event
    // follows, so the lock also lets go on its own after a short time.
    target.current = {
      key,
      timer: window.setTimeout(() => {
        target.current = null
      }, 400),
    }
    root.scrollTo?.({ top, behavior: 'smooth' })
  }

  return (
    <section className="wb-card model-picker" aria-label="添加模型">
      <input
        type="search"
        aria-label="搜索模型"
        placeholder="搜索模型名称或编号"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="model-jump" role="toolbar" aria-label="按类别跳到">
        {SECTIONS.map(({ key, fn, label }) => {
          const section = sections.find((s) => s.key === key)
          const count = section?.assets.length ?? 0
          return (
            <button
              key={key}
              type="button"
              className="model-jump-cell"
              aria-current={current === key}
              disabled={!count}
              title={count ? `${label}（${count}）` : `${label}（当前没有）`}
              onClick={() => jump(key)}
            >
              <ItemFunctionIcon fn={fn} name={label === '灯箱' ? '灯箱' : undefined} size={18} />
              <span>{label}</span>
            </button>
          )
        })}
      </div>
      <div className="model-list" ref={listRef}>
        {sections.length === 0 && <p className="hint">没有符合条件的模型。</p>}
        {sections.map((section) => {
          const shared = sharedNames(section.assets)
          return (
            <div key={section.key} className="model-section">
              <h5 data-section={section.key}>
                <ItemFunctionIcon
                  fn={section.fn}
                  name={section.label === '灯箱' ? '灯箱' : undefined}
                  size={15}
                />
                {section.label}
                <em>{section.assets.length}</em>
              </h5>
              <ul>
                {section.assets.map((asset) => {
                  const image = asset.productImage ?? asset.preview
                  const propThumbnail = OTHER_THUMBNAILS[asset.id]
                  const imageUrl = isCustomLogo({ assetId: asset.id })
                    ? customLogoThumbnail
                    : (propThumbnail ??
                      SEATING_THUMBNAILS[`./seating-thumbnails/${asset.id}.webp`] ??
                      SIGNAGE_THUMBNAILS[`./signage-thumbnails/${asset.id}-${market}.webp`] ??
                      (image && thumbnailUrl(image.url)))
                  const pointPlaced = isPointPlaced?.(asset) ?? false
                  const pending = pendingAssetId === asset.id
                  return (
                    <li key={asset.id}>
                      <button
                        type="button"
                        className="model-row"
                        aria-pressed={pointPlaced ? pending : undefined}
                        aria-label={`添加 ${asset.name}`}
                        title={pointPlaced ? '选款后在画布上点击放置' : '点击添加模型'}
                        onClick={() => {
                          onPick(asset)
                          setLastPicked(pointPlaced ? null : asset.id)
                        }}
                      >
                        {imageUrl ? (
                          <img
                            src={imageUrl}
                            alt=""
                            loading="lazy"
                            style={propThumbnail ? { background: 'transparent' } : undefined}
                          />
                        ) : (
                          <span className="model-row-empty" />
                        )}
                        <span className="model-row-text">
                          <span className="model-row-name">{asset.name}</span>
                          <span className="hint">
                            {shared.has(asset.name) ? `${asset.variant} · ` : ''}
                            {size(asset)}
                          </span>
                          <span className="model-card-tags">
                            {!asset.placeable && (
                              <span className="tag" title="没有三维模型，按真实尺寸方框占位">
                                占位
                              </span>
                            )}
                            {asset.productImageMatch === 'approximate' && (
                              <span className="tag">同类参考图</span>
                            )}
                            {pending && <span className="tag model-placement-status">待放置</span>}
                            {lastPicked === asset.id && <span className="tag done">已添加</span>}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
