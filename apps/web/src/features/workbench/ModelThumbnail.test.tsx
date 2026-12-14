import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { makeAsset } from '../../test-utils/factories.ts'
import { ModelThumbnail } from './ModelThumbnail.tsx'
import { modelThumbnail } from './model-thumbnail.ts'
import { thumbnailSources } from './model-thumbnail-data.ts'
afterEach(cleanup)
it('派生图失败回退源图，两者失败时保留占位，换款后恢复', () => {
  const { container, rerender } = render(
    <ModelThumbnail src="/derived.webp" fallback="/source.webp" />,
  )
  expect(container.querySelector('img')?.getAttribute('loading')).toBe('lazy')
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/source.webp')
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('.model-row-empty')).not.toBeNull()
  rerender(<ModelThumbnail src="/new.webp" fallback="/source.webp" />)
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/new.webp')
})
it('目录原图变化时回退实时原图，避免派生图绑定旧型号画面', () => {
  const asset = makeAsset({
    id: 'asset-408124',
    productImage: {
      fileId: '00000000-0000-4000-8000-000000000001',
      url: '/source',
      bytes: 1,
      sha256: thumbnailSources['asset-408124']!,
    },
  })
  expect(modelThumbnail(asset, 'domestic')).toContain('model-thumbnails/asset-408124.webp')
  expect(
    modelThumbnail(
      { ...asset, productImage: { ...asset.productImage!, sha256: 'a'.repeat(64) } },
      'domestic',
    ),
  ).toBeUndefined()
  expect(modelThumbnail({ ...asset, id: 'asset-99999999' }, 'domestic')).toBeUndefined()
})
it('市场切换选择对应字标缩略图', () => {
  const asset = makeAsset({ id: 'asset-33868330' })
  expect(modelThumbnail(asset, 'domestic')).toContain('asset-33868330-domestic.webp')
  expect(modelThumbnail(asset, 'overseas')).toContain('asset-33868330-overseas.webp')
})
it('缺少本地私有灯箱原图时仍使用随前端发布的缩略图', () => {
  const asset = makeAsset({ id: 'asset-90000003', productImage: null, preview: null })
  expect(modelThumbnail(asset, 'domestic')).toContain('asset-90000003.webp')
  expect(modelThumbnail(asset, 'overseas')).toContain('asset-90000003.webp')
  expect(modelThumbnail({ ...asset, id: 'asset-99999999' }, 'domestic')).toBeUndefined()
})
