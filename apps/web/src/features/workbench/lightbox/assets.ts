import type { LightboxProduct } from '@store/shared'

export const assetUrls: Record<LightboxProduct, Record<string, string>> = {
  x6: {
    hero: new URL('./assets/x6-hero.webp', import.meta.url).href,
    logo: new URL('./assets/x6-logo.webp', import.meta.url).href,
    slogan: new URL('./assets/x6-slogan.webp', import.meta.url).href,
    product: new URL('./assets/x6-product.webp', import.meta.url).href,
  },
  ap3: {
    hero: new URL('./assets/ap3-hero.webp', import.meta.url).href,
    logo: new URL('./assets/ap3-logo.webp', import.meta.url).href,
    slogan: new URL('./assets/ap3-slogan.webp', import.meta.url).href,
    product: new URL('./assets/ap3-product.webp', import.meta.url).href,
    legal: new URL('./assets/ap3-legal.webp', import.meta.url).href,
  },
  'go-ultra': {
    hero: new URL('./assets/go-ultra-hero.webp', import.meta.url).href,
    logo: new URL('./assets/go-ultra-logo.webp', import.meta.url).href,
    slogan: new URL('./assets/go-ultra-slogan.webp', import.meta.url).href,
    product: new URL('./assets/go-ultra-product.webp', import.meta.url).href,
  },
  ag: {
    hero: new URL('./assets/ag-hero.webp', import.meta.url).href,
    logo: new URL('./assets/ag-logo.webp', import.meta.url).href,
    product: new URL('./assets/ag-product.webp', import.meta.url).href,
    slogan: new URL('./assets/ag-slogan.webp', import.meta.url).href,
    legal: new URL('./assets/ag-legal.webp', import.meta.url).href,
  },
  luna: {
    hero: new URL('./assets/luna-hero.webp', import.meta.url).href,
    logo: new URL('./assets/luna-logo.webp', import.meta.url).href,
    slogan: new URL('./assets/luna-slogan.webp', import.meta.url).href,
    logoPortrait: new URL('./assets/luna-logoPortrait.webp', import.meta.url).href,
    sloganPortrait: new URL('./assets/luna-sloganPortrait.webp', import.meta.url).href,
    white: new URL('./assets/luna-white.webp', import.meta.url).href,
    black: new URL('./assets/luna-black.webp', import.meta.url).href,
    signature: new URL('./assets/luna-signature.webp', import.meta.url).href,
  },
}
