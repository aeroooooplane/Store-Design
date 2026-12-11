import type { ShopType } from '@store/shared'
import { ISLAND_PLATFORM_HEIGHT_M } from './island-platform.ts'

/** Existing room slab dimensions; y=0 is always the props' floor reference. */
export function floorConstruction(shopType: ShopType) {
  const thickness = shopType === 'island' ? ISLAND_PLATFORM_HEIGHT_M : 0.16
  return { thickness, top: 0, contextTop: shopType === 'island' ? -thickness : 0 }
}
