import type { Asset } from '../schemas/asset.ts'
import type { LayoutItem } from '../schemas/layout.ts'
import type { Market } from '../enums.ts'
import { advertisingScreenName, LEGACY_PORTRAIT_SCREENS } from './advertising-screen.ts'

/** 用户确认的标识顺序，同一型号按项目市场显示对应字标。 */
export const SIGNAGE_OPTIONS: Record<string, Record<Market, string>> = {
  'asset-90000111': { domestic: '徕卡墙组合 1200', overseas: '徕卡墙组合 1200' },
  'asset-90000112': { domestic: '徕卡墙组合 1990', overseas: '徕卡墙组合 1990' },
  'asset-90000113': { domestic: '徕卡墙组合 3000', overseas: '徕卡墙组合 3000' },
  'asset-20533337': { domestic: '影石 Insta360', overseas: 'Insta360' },
  'asset-33868330': {
    domestic: '影石 Insta360 始于敢想',
    overseas: 'Insta360 Think Bold',
  },
  'asset-11483499': { domestic: '影翎 ANTIGRAVITY', overseas: 'ANTIGRAVITY' },
  'asset-90000004': { domestic: '自定义LOGO', overseas: '自定义LOGO' },
}

const SEATING_NAMES: Record<string, string> = {
  'asset-90000002': '培训坐凳',
  'asset-569180': '培训坐凳组合',
  'asset-90000005': '字母凳',
  'asset-15903874': '字母凳组合',
}

export const FLIGHT_STAND = 'asset-16510684'

type Option = readonly [id: string, name?: string]

const si2Cabinets: Option[] = [
  ['asset-34327615', '1.2米配件柜'],
  ['asset-36890994', '2.4米配件柜（场景）'],
  ['asset-36887885', '2.4米配件柜（AVBU）'],
  ['asset-15903179', '3.6米配件柜'],
]
export const SI2_CABINET_IDS = new Set(si2Cabinets.map(([id]) => id))

// 先按 SI 和类别过滤，再取组内次序。缺席的型号不占位，不依赖接口返回顺序。
const options: Option[] = [
  // 中岛桌
  ['asset-408124'], // SI1.0 普通
  ['asset-24312623'], // SI2.0 普通
  ['asset-41053706'], // 亮脚
  ['asset-36882381', '0.6米产品展示台（空台）'],
  ['asset-37747692', '0.6米产品展示台（X5）'],
  ['asset-37747693', '0.6米产品展示台（GO Ultra）'],
  ['asset-37747691', '0.6米产品展示台（ANTIGRAVITY）'],

  // 开箱桌
  ['asset-1788391'], // SI1.0 普通
  ['asset-16469753'], // SI2.0 普通
  ['asset-41277543'], // 亮脚
  ['asset-666964', '1.8米边桌开箱桌'],
  ['asset-90000612', '1.8米边桌开箱桌'],

  // 收银
  ['asset-90000609'], // 0.9 米
  ['asset-90000608'], // 1.5 米
  ['asset-24488377'], // 1.8 米
  ['asset-24432224', '1.8米收银台（左）'],
  ['asset-90000614', '1.8米收银台（右）'],
  ['asset-90000615', '1.8米边桌收银台（左）'],
  ['asset-90000613', '1.8米边桌收银台（右）'],
  ['asset-2360478', '1.8米边桌收银台'],

  // 配件柜、储物柜
  ['asset-2595882'], // SI1.0 1.2 米
  ['asset-323015'], // SI1.0 1.6 米
  ...si2Cabinets,
  ['asset-34320268', '1.8米边桌配件柜（带托盘）'],
  ['asset-33660153', '1.8米边桌配件柜（带托盘）'],
  ['asset-90000610', '1.8米边桌配件柜（无托盘）'],
  ['asset-28192911', '1.8米边桌配件柜（无托盘）'],
  ['asset-752992', '1.8米边桌储物柜（带托盘）'],
  ['asset-90000611', '1.8米边桌储物柜（无托盘）'],

  // 屏幕
  ['asset-11479197'], // 默认 75 寸，尺寸在详情卡切换
  ['asset-2587726'], // 电子水牌

  // 其他
  [FLIGHT_STAND],
  ['asset-90000606'], // X6
  ['asset-1691382', 'X3 相机放大模型'],
  ['asset-90000607'], // MM93
  ['asset-1688589'], // 赛车服
  ['asset-40808068'], // 骑行
  ['asset-1567211'], // 柯基犬
  ['asset-40888228'], // 岩石
]

const byId = new Map(options.map(([id, name], order) => [id, { name, order }]))

/** 添加模型、平面图和交付图例统一按编号取名，保留未配置别名的目录原名。 */
export function modelDisplayName(
  id: string | null | undefined,
  fallback: string,
  market: Market = 'domestic',
): string {
  if (!id) return fallback
  // 广告机在列表中只有一个入口，尺寸和方向由实例决定。
  if (advertisingScreenName(id) || LEGACY_PORTRAIT_SCREENS.has(id)) return '广告机'
  return SIGNAGE_OPTIONS[id]?.[market] ?? SEATING_NAMES[id] ?? byId.get(id)?.name ?? fallback
}

export function pickerOrder(id: string) {
  return byId.get(id)?.order ?? options.length
}

type HeightSource =
  | Pick<Asset, 'id' | 'function' | 'footprint'>
  | Pick<LayoutItem, 'assetId' | 'function' | 'h' | 'placeholder'>

/** 图纸台高以米计。SI2.0 手册 117–120、130–139 页。台上设备、托盘和背板不计入台高。 */
export function worktopHeight(model: HeightSource): number | undefined {
  const id = 'footprint' in model ? model.id : model.assetId
  if (!id || ('placeholder' in model && model.placeholder) || id === 'asset-28034994')
    return undefined
  // 无托盘的 SI2.0 深柜单独保留 H1300，立式配件柜也不按边桌处理。
  if (id === 'asset-28192911') return 1.3
  switch (model.function) {
    case 'island_table':
    case 'unboxing_table':
    case 'cashier':
    case 'display_stand':
    case 'side_cabinet':
    case 'storage':
      return 0.9
    default:
      return undefined
  }
}

/** 仅用于显示与交付。摆放、三维、碰撞和存档继续使用模型实际总高。 */
export function modelDisplayHeight(model: HeightSource): number {
  return worktopHeight(model) ?? ('footprint' in model ? model.footprint.h : model.h)
}
