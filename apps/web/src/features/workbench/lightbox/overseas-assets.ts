import type { LightboxProduct } from '@store/shared'
import { assetUrls } from './assets.ts'

export const overseasAssetUrls: Record<LightboxProduct, Record<string, string>> = {
  luna: {
    hero: new URL('./assets-overseas/luna-hero.webp', import.meta.url).href,
    logo: new URL('./assets-overseas/luna-logo.webp', import.meta.url).href,
    slogan: new URL('./assets-overseas/luna-slogan.webp', import.meta.url).href,
    product: new URL('./assets-overseas/luna-product.webp', import.meta.url).href,
  },
  x6: {
    hero: new URL('./assets-overseas/x6-hero.webp', import.meta.url).href,
    logo: new URL('./assets-overseas/x6-logo.webp', import.meta.url).href,
    slogan: new URL('./assets-overseas/x6-slogan.webp', import.meta.url).href,
    product: new URL('./assets-overseas/x6-product.webp', import.meta.url).href,
  },
  ag: {
    hero: new URL('./assets-overseas/ag-hero.webp', import.meta.url).href,
    logo: new URL('./assets-overseas/ag-logo.webp', import.meta.url).href,
    product: new URL('./assets-overseas/ag-product.webp', import.meta.url).href,
    slogan: new URL('./assets-overseas/ag-slogan.webp', import.meta.url).href,
    legal: new URL('./assets-overseas/ag-legal.webp', import.meta.url).href,
  },
  'go-ultra': {
    hero: new URL('./assets-overseas/go-ultra-hero.webp', import.meta.url).href,
    logo: new URL('./assets-overseas/go-ultra-logo.webp', import.meta.url).href,
    slogan: new URL('./assets-overseas/go-ultra-slogan.webp', import.meta.url).href,
    product: new URL('./assets-overseas/go-ultra-product.webp', import.meta.url).href,
  },
  ap3: {
    hero: assetUrls.ap3.hero!,
    product: assetUrls.ap3.product!,
    logo: new URL('./assets-overseas/ap3-logo.webp', import.meta.url).href,
  },
}
