import type { LayoutItem } from '../schemas/layout.ts'

type Desk = Pick<LayoutItem, 'assetId' | 'function' | 'placeholder' | 'hideStools'>
export const EDGE_UNBOXING_ID = 'asset-90000612'
export const EDGE_STOOL_Z = 0.55
const first = [-0.378, 0.409].flatMap((x) =>
  [-0.88, 0.88].map((z) => ({ x, z, w: 0.44, d: 0.438 })),
)
const second = [-0.2445, 0.3555].flatMap((x) =>
  [-0.585, 0.585].map((z) => ({ x, z, w: 0.456, d: 0.46 })),
)
const side = [-0.394, 0.406].map((z) => ({ x: 0.599, z, w: 0.438, d: 0.44 }))
const added = [-0.4, 0.4].map((x) => ({ x, z: EDGE_STOOL_Z, w: 0.456, d: 0.46 }))
export function attachedStools(item: Desk) {
  if (item.function !== 'unboxing_table' || item.placeholder || item.hideStools) return []
  switch (item.assetId) {
    case 'asset-1788391':
      return first
    case 'asset-666964':
      return side
    case 'asset-16469753':
    case 'asset-41277543':
      return second
    case EDGE_UNBOXING_ID:
      return added
    default:
      return []
  }
}
