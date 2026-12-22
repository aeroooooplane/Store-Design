/** 仅控制“添加模型”的展示。按编号排，目录里的原名称、用途和已保存的引用不变。 */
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
  ['asset-11479197', '广告机'], // 默认 75 寸，尺寸在详情卡切换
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

export function pickerName(id: string) {
  return byId.get(id)?.name
}

export function pickerOrder(id: string) {
  return byId.get(id)?.order ?? options.length
}
