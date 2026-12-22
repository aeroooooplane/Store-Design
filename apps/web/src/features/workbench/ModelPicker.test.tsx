import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CUSTOM_LOGO_ID, customLogoAsset, wallArtAsset } from '@store/shared'
import type { Asset, AssetCategory, Market, SiStyle } from '@store/shared'
import { makeAsset } from '../../test-utils/factories.ts'
import { ModelPicker, pickableSections } from './ModelPicker.tsx'

const file = (name: string) => ({
  fileId: '00000000-0000-4000-8000-000000000001',
  url: `/api/v1/files/${name}`,
  bytes: 1,
  sha256: 'a'.repeat(64),
})

function asset(
  id: string,
  standardName: string,
  category: AssetCategory,
  overrides: Partial<Asset> = {},
): Asset {
  return makeAsset({
    id,
    name: `${standardName} · 变体`,
    standardName,
    variant: '变体',
    category,
    function: 'other',
    footprint: { w: 1.8, d: 1, h: 0.9 },
    front: 'any',
    facingConfidence: null,
    preview: file(`${id}-preview`),
    ...overrides,
  })
}

const catalog = [
  asset('asset-1', '1.8米配件柜', '软装道具', { function: 'accessory_cabinet' }),
  asset('asset-2', '1.8米中岛桌', '软装道具', {
    function: 'island_table',
    productImage: file('island'),
    productImageMatch: 'exact',
  }),
  asset('asset-3', '1.8米亮脚中岛桌', '软装道具', {
    siFamily: 'SI2.0',
    function: 'island_table',
    productImage: file('island'),
    productImageMatch: 'approximate',
  }),
  asset('asset-4', '广告机', '信息化物料', {
    siFamily: '通用',
    function: 'screen',
    placeable: false,
    footprint: { w: 1.69, d: 0.05, h: 0.958 },
  }),
  asset('asset-20533337', '墙面LOGO', '品牌标识', {
    siFamily: '通用',
    function: 'signage',
    placeable: false,
  }),
  asset('asset-6', '休闲沙发', '非标陈列', { siFamily: '非标', function: 'seating' }),
  asset('asset-7', '消防栓箱', '环境设施', { siFamily: '通用', placeable: false }),
  asset('asset-8', '灯箱墙贴', '信息化物料', { siFamily: '通用', function: 'signage' }),
]

it('allows the current Leica wall combinations under SI1.0 signage', () => {
  const leica = asset('asset-90000111', '徕卡墙画框组合 1200（含联名LOGO）', '软装道具', {
    function: 'signage',
    siFamily: 'SI2.0',
  })
  const ordinary = asset('asset-other', '普通墙面标识', '软装道具', {
    function: 'signage',
    siFamily: 'SI2.0',
  })
  expect(
    pickableSections([leica, ordinary], 'SI1.0').find((section) => section.key === 'signage')
      ?.assets,
  ).toEqual([{ ...leica, name: '徕卡墙组合 1200' }])
})

it('列表只显示广告机，添加时仍使用默认 75 寸型号', () => {
  const screens = [
    asset('asset-11479197', '75寸横屏广告机', '信息化物料', { function: 'screen' }),
    asset('asset-2595839', '75寸竖屏广告机', '信息化物料', { function: 'screen' }),
    asset('asset-2597250', '55寸竖屏广告机', '信息化物料', { function: 'screen' }),
    asset('asset-3021147', '65寸横屏广告机', '信息化物料', { function: 'screen' }),
  ]
  const entries = pickableSections(screens, 'SI1.0').flatMap((section) => section.assets)
  expect(entries.map(({ id, name }) => [id, name])).toEqual([['asset-11479197', '广告机']])
})

afterEach(cleanup)

describe('pickableSections', () => {
  const fixture = (siFamily: SiStyle, fn: Asset['function'], ids: number[]) =>
    ids.map((id) => asset('asset-' + id, '同名道具', '软装道具', { siFamily, function: fn }))

  it.each(['domestic', 'overseas'] as const)(
    'SI2.0 %s 的桌台和其他按指定型号排序，试飞台只出现一次',
    (market) => {
      const source = [
        ...fixture('SI2.0', 'island_table', [41053706, 24312623]),
        ...fixture('SI2.0', 'display_stand', [16510684, 37747691, 37747693, 37747692, 36882381]),
        ...fixture('SI2.0', 'unboxing_table', [90000612, 41277543, 16469753]),
        ...fixture('SI2.0', 'cashier', [33819654, 90000613, 90000615, 24432224, 90000614]),
        ...fixture(
          'SI2.0',
          'other',
          [40888228, 1567211, 40808068, 1688589, 90000607, 1691382, 90000606],
        ),
        ...fixture('SI2.0', 'screen', [2587726, 11479197]),
      ]
      const sections = pickableSections(source, 'SI2.0', market)
      expect(sections.map((s) => [s.label, s.assets.map((a) => Number(a.id.slice(6)))])).toEqual([
        ['中岛桌', [24312623, 41053706, 36882381, 37747692, 37747693, 37747691]],
        ['开箱桌', [16469753, 41277543, 90000612]],
        ['收银', [24432224, 90000614, 90000615, 90000613]],
        ['屏幕', [11479197, 2587726]],
        ['其他', [16510684, 90000606, 1691382, 90000607, 1688589, 40808068, 1567211, 40888228]],
      ])
      expect(sections[0]?.assets.slice(2).map((a) => a.name)).toEqual([
        '0.6米产品展示台（空台）',
        '0.6米产品展示台（X5）',
        '0.6米产品展示台（GO Ultra）',
        '0.6米产品展示台（ANTIGRAVITY）',
      ])
      expect(sections[2]?.assets.map((a) => a.name)).toEqual([
        '1.8米收银台（左）',
        '1.8米收银台（右）',
        '1.8米边桌收银台（左）',
        '1.8米边桌收银台（右）',
      ])
      expect(sections.at(-1)?.assets[0]?.function).toBe('display_stand')
      expect(pickableSections(source, 'SI1.0')).toEqual([])
    },
  )

  it('SI1.0 同类边桌排最后，托盘款在无托盘款前，不补出缺席型号', () => {
    const source = [
      ...fixture('SI1.0', 'unboxing_table', [666964, 1788391]),
      ...fixture('SI1.0', 'cashier', [2360478, 24488377, 90000608, 90000609]),
      ...fixture('SI1.0', 'side_cabinet', [90000610, 34320268]),
      ...fixture('SI1.0', 'accessory_cabinet', [323015, 2595882]),
      ...fixture('SI1.0', 'storage', [90000611, 752992]),
    ]
    const sections = pickableSections(source, 'SI1.0')
    expect(sections.map((s) => s.assets.map((a) => Number(a.id.slice(6))))).toEqual([
      [1788391, 666964],
      [90000609, 90000608, 24488377, 2360478],
      [2595882, 323015, 34320268, 90000610],
      [752992, 90000611],
    ])
    expect(sections.map((s) => s.assets.at(-1)?.name)).toEqual([
      '1.8米边桌开箱桌',
      '1.8米边桌收银台',
      '1.8米边桌配件柜（无托盘）',
      '1.8米边桌储物柜（无托盘）',
    ])
    const leftOnly = fixture('SI2.0', 'cashier', [33819654, 24432224])
    expect(pickableSections(leftOnly, 'SI2.0')[0]?.assets.map((a) => a.id)).toEqual([
      'asset-24432224',
    ])
  })

  it('搜索原名、新名和编号均能选中同一个边桌收银台', () => {
    const old = asset('asset-90000613', '原始型号', '软装道具', {
      name: '1.8米收银桌(右)',
      siFamily: 'SI2.0',
      function: 'cashier',
    })
    const onPick = vi.fn()
    render(<ModelPicker assets={[old]} siStyle="SI2.0" onPick={onPick} />)
    for (const value of ['收银桌(右)', '边桌收银台', '90000613']) {
      fireEvent.change(screen.getByLabelText('搜索模型'), { target: { value } })
      fireEvent.click(screen.getByRole('button', { name: '添加 1.8米边桌收银台（右）' }))
      expect(onPick).toHaveBeenLastCalledWith({ ...old, name: '1.8米边桌收银台（右）' })
    }
    expect(old.name).toBe('1.8米收银桌(右)')
  })
  it.each(['domestic', 'overseas'] as const)(
    '在 SI2.0 / %s 合并配件边柜并保留指定四款配件柜',
    (market) => {
      const cabinets = [
        ['asset-34327615', '1.2米配件柜'],
        ['asset-24482600', '1.2米配件柜(AVBU)'],
        ['asset-36890994', '2.4米配件柜(场景)'],
        ['asset-6799167', '2.4米配件柜(场景)'],
        ['asset-36887885', '2.4米配件柜(AVBU)'],
        ['asset-36929122', '2.4米配件柜(AVBU+影石Insta360)'],
        ['asset-15903179', '3.6米配件柜'],
        ['asset-36857093', '3.6米配件柜(AVBU)'],
      ].map(([id, name]) =>
        asset(id!, name!, '软装道具', { function: 'accessory_cabinet', siFamily: 'SI2.0' }),
      )
      const side = asset('asset-28192911', '1.8米配件边柜', '软装道具', {
        function: 'side_cabinet',
        siFamily: 'SI2.0',
      })
      cabinets.unshift(
        side,
        asset('asset-33660153', '1.8米配件边柜(带托盘)', '软装道具', {
          function: 'side_cabinet',
          siFamily: 'SI2.0',
        }),
      )
      const before = structuredClone(cabinets)
      const section = pickableSections(cabinets, 'SI2.0', market).find(
        (s) => s.key === 'accessory_cabinet',
      )
      expect(section?.assets.map(({ id, name }) => [id, name])).toEqual([
        ['asset-34327615', '1.2米配件柜'],
        ['asset-36890994', '2.4米配件柜（场景）'],
        ['asset-36887885', '2.4米配件柜（AVBU）'],
        ['asset-15903179', '3.6米配件柜'],
        ['asset-33660153', '1.8米边桌配件柜（带托盘）'],
        ['asset-28192911', '1.8米边桌配件柜（无托盘）'],
      ])
      expect(section?.assets.at(-1)?.function).toBe('side_cabinet')
      expect(cabinets).toEqual(before)
    },
  )

  it('两版SI都隐藏中岛陈列柜组合，保留其他中岛桌和SI1.0配件柜', () => {
    const combo = asset('asset-28034994', '中岛陈列柜组合', '非标陈列', {
      function: 'island_table',
      siFamily: '非标',
    })
    const ordinary = catalog.find((a) => a.id === 'asset-3')!
    const si1Table = catalog.find((a) => a.id === 'asset-2')!
    const si1Cabinet = catalog[0]!
    const source = [combo, ordinary, si1Cabinet, si1Table]
    expect(pickableSections(source, 'SI2.0').flatMap((s) => s.assets)).toEqual([ordinary])
    expect(pickableSections(source, 'SI1.0').flatMap((s) => s.assets)).toEqual([
      si1Table,
      si1Cabinet,
    ])
  })

  it.each([
    ['SI1.0', 'domestic'],
    ['SI1.0', 'overseas'],
    ['SI2.0', 'domestic'],
    ['SI2.0', 'overseas'],
  ] as [SiStyle, Market][])('在 %s / %s 将自定义 LOGO 排在影翎下方', (si, market) => {
    const selected = [
      ['asset-90000111', '徕卡墙组合 1200', '徕卡墙组合 1200'],
      ['asset-90000112', '徕卡墙组合 1990', '徕卡墙组合 1990'],
      ['asset-90000113', '徕卡墙组合 3000', '徕卡墙组合 3000'],
      ['asset-20533337', '影石 Insta360', 'Insta360'],
      ['asset-33868330', '影石 Insta360 始于敢想', 'Insta360 Think Bold'],
      ['asset-11483499', '影翎 ANTIGRAVITY', 'ANTIGRAVITY'],
      [CUSTOM_LOGO_ID, '自定义LOGO', '自定义LOGO'],
    ] as const
    const source = [
      ...[...selected].reverse().map(([id]) =>
        id === CUSTOM_LOGO_ID
          ? customLogoAsset()
          : asset(id, id.startsWith('asset-900001') ? '徕卡墙画面组合' : '墙面LOGO', '软装道具', {
              siFamily: 'SI2.0',
              category: id.startsWith('asset-900001') ? '软装道具' : '品牌标识',
              function: 'signage',
            }),
      ),
      ...['asset-90000101', 'asset-36929204', 'asset-33917980', 'asset-40910342'].map((id) =>
        asset(id, '徕卡墙或旧标识', '品牌标识', { function: 'signage' }),
      ),
    ]
    const before = structuredClone(source)
    const signs = pickableSections(source, si, market).find((s) => s.key === 'signage')?.assets
    expect(signs?.map(({ id, name }) => [id, name])).toEqual(
      selected.map(([id, domestic, overseas]) => [id, market === 'domestic' ? domestic : overseas]),
    )
    expect(source).toEqual(before)
  })

  it('按精确编号隐藏LED和审核停用款，保留在用水牌及其他名称含LED的物料', () => {
    const reviewed = [
      ...['asset-11525629', 'asset-11511980', 'asset-2463847'].map((id) =>
        asset(id, 'LED屏', '信息化物料', { retired: false }),
      ),
      asset('asset-958185', '电子水牌', '信息化物料'),
      asset('asset-2587726', '电子水牌', '信息化物料'),
      asset('asset-990001', 'LED摄影补光展示道具', '非标陈列'),
    ]
    const ids = pickableSections(reviewed, 'SI1.0').flatMap((s) => s.assets.map((a) => a.id))
    expect(ids).toEqual(['asset-2587726', 'asset-990001'])
    expect(reviewed).toHaveLength(6)
    expect(reviewed[0]?.retired).toBe(false)
  })

  it('offers furniture of the project SI and every style-free category, never 环境设施', () => {
    const si1 = pickableSections(catalog, 'SI1.0')
    expect(si1.map((s) => [s.label, s.assets.map((a) => a.id)])).toEqual([
      ['中岛桌', ['asset-2']],
      ['配件柜', ['asset-1']],
      ['坐凳', ['asset-6']],
      ['屏幕', ['asset-4']],
      ['灯箱', ['asset-8']],
      ['标识', ['asset-20533337']],
    ])
    const si2 = pickableSections(catalog, 'SI2.0')
    expect(si2.find((s) => s.label === '中岛桌')?.assets.map((a) => a.id)).toEqual(['asset-3'])
  })
})

it.each([
  ['SI1.0', 'domestic'],
  ['SI1.0', 'overseas'],
  ['SI2.0', 'domestic'],
  ['SI2.0', 'overseas'],
] as [SiStyle, Market][])(
  '坐凳在%s/%s保留单凳与组合的顺序和尺寸，列表和搜索均隐藏双人沙发且原目录不变',
  (si, market) => {
    const source = [
      wallArtAsset(),
      asset('asset-3356837', '休闲沙发', '非标陈列', {
        name: '2米双人沙发',
        siFamily: '非标',
        function: 'seating',
        footprint: { w: 2, d: 0.971, h: 0.829 },
      }),
      asset('asset-569180', '培训坐凳', '软装道具', {
        function: 'seating',
        footprint: { w: 1.25, d: 1.261, h: 0.35 },
      }),
      asset('asset-15903874', '字母凳', '软装道具', {
        siFamily: 'SI2.0',
        function: 'seating',
        footprint: { w: 1.301, d: 1.1, h: 0.45 },
      }),
      asset('asset-90000005', '字母凳', '软装道具', {
        siFamily: 'SI2.0',
        function: 'seating',
        footprint: { w: 0.45, d: 0.45, h: 0.45 },
      }),
      asset('asset-90000002', '培训坐凳', '软装道具', {
        name: '培训坐凳（单凳·H350）',
        function: 'seating',
        footprint: { w: 0.45, d: 0.45, h: 0.35 },
      }),
    ]
    const before = structuredClone(source)
    render(<ModelPicker assets={source} siStyle={si} market={market} onPick={vi.fn()} />)
    for (const value of ['沙发', '3356837']) {
      fireEvent.change(screen.getByLabelText('搜索模型'), { target: { value } })
      expect(screen.queryByRole('button', { name: /^添加 / })).toBeNull()
    }
    const seats = pickableSections(source, si, market).find((s) => s.key === 'seating')!.assets
    expect(seats.map((a) => [a.id, a.name])).toEqual(
      si === 'SI1.0'
        ? [
            ['asset-90000002', '培训坐凳'],
            ['asset-569180', '培训坐凳组合'],
          ]
        : [
            ['asset-90000005', '字母凳'],
            ['asset-15903874', '字母凳组合'],
          ],
    )
    expect(seats.map((a) => a.footprint)).toEqual(
      seats.map((a) => source.find((s) => s.id === a.id)!.footprint),
    )
    expect(source).toEqual(before)
    expect(
      pickableSections(source, si, market).find((s) => s.key === 'lightbox')?.assets[0]?.name,
    ).toBe('灯箱')
  },
)

describe('ModelPicker', () => {
  it('uses the transparent X6 thumbnail when the model is pending placement', () => {
    const x6 = asset('asset-90000606', 'X6 橱窗模型', '非标陈列')
    render(<ModelPicker assets={[x6]} siStyle="SI2.0" pendingAssetId={x6.id} onPick={vi.fn()} />)
    const row = screen.getByRole('button', { name: /添加 X6 橱窗模型/ })
    const thumbnail = row.querySelector('img')
    expect(thumbnail?.getAttribute('src')).toContain('asset-90000606.webp')
    expect(thumbnail?.classList.contains('model-thumbnail')).toBe(true)
  })
  it.each([
    ['SI1.0', 'domestic'],
    ['SI1.0', 'overseas'],
    ['SI2.0', 'domestic'],
    ['SI2.0', 'overseas'],
  ] as const)(
    'offers the MM93 racer under other for %s / %s with its transparent thumbnail',
    (si, market) => {
      const racer = asset('asset-90000607', '联名赛车橱窗模型', '非标陈列', {
        name: 'MM93 × Insta360 赛车',
        siFamily: '非标',
        function: 'other',
        front: '+Z',
        installation: 'floor',
        footprint: { w: 0.798, d: 2.1, h: 1.119 },
      })
      const onPick = vi.fn()
      render(<ModelPicker assets={[racer]} siStyle={si} market={market} onPick={onPick} />)
      const row = within(screen.getByRole('heading', { name: /^其他/ }).parentElement!).getByRole(
        'button',
        { name: '添加 MM93 × Insta360 赛车' },
      )
      expect(row.querySelector('img')?.getAttribute('src')).toContain('asset-90000607.webp')
      expect(row.querySelector('img')?.classList.contains('model-thumbnail')).toBe(true)
      expect(row.textContent).toContain('798 × 2100 × 1119 mm')
      fireEvent.click(row)
      expect(onPick).toHaveBeenCalledWith(racer)
    },
  )
  it('只高亮当前待放置的型号，更换型号时清除上一项', () => {
    const logo = customLogoAsset()
    const models = [logo, catalog[1]!]
    const onPick = vi.fn()
    const { rerender } = render(
      <ModelPicker
        assets={models}
        siStyle="SI1.0"
        onPick={onPick}
        isPointPlaced={() => true}
        pendingAssetId={logo.id}
      />,
    )
    const logoButton = screen.getByRole('button', { name: '添加 自定义LOGO' })
    const furnitureButton = screen.getByRole('button', { name: '添加 1.8米中岛桌 · 变体' })
    expect(logoButton.getAttribute('aria-pressed')).toBe('true')
    expect(within(logoButton).getByText('待放置')).toBeTruthy()
    fireEvent.click(furnitureButton)
    expect(onPick).toHaveBeenCalledWith(catalog[1])
    rerender(
      <ModelPicker
        assets={models}
        siStyle="SI1.0"
        onPick={onPick}
        isPointPlaced={() => true}
        pendingAssetId={models[1]!.id}
      />,
    )
    expect(logoButton.getAttribute('aria-pressed')).toBe('false')
    expect(furnitureButton.getAttribute('aria-pressed')).toBe('true')
    expect(within(furnitureButton).getByText('待放置')).toBeTruthy()
  })

  it('以无托盘名称选取原配件边柜，保留真实尺寸和模型引用', () => {
    const cabinet = asset('asset-28192911', '1.8米配件边柜（高1.3米）', '软装道具', {
      name: '1.8米配件边柜（高1.3米）',
      function: 'side_cabinet',
      siFamily: 'SI2.0',
      footprint: { w: 1.8, d: 0.721, h: 1.3 },
      glb: file('cabinet-model'),
    })
    const onPick = vi.fn()
    render(<ModelPicker assets={[cabinet]} siStyle="SI2.0" onPick={onPick} />)
    const option = screen.getByRole('button', { name: '添加 1.8米边桌配件柜（无托盘）' })
    expect(within(option).getByText('1800 × 721 × 1300 mm')).toBeTruthy()
    expect(screen.queryByText('1.8米配件边柜（高1.3米）')).toBeNull()
    fireEvent.click(option)
    expect(onPick).toHaveBeenCalledWith({ ...cabinet, name: '1.8米边桌配件柜（无托盘）' })
    expect(cabinet.name).toBe('1.8米配件边柜（高1.3米）')
  })

  it('切换市场时同时更新名称与实际模型缩略图，添加时保留原市场模型引用', () => {
    const logo = asset('asset-33868330', '墙面LOGO', '品牌标识', {
      function: 'signage',
      market: 'domestic',
      glb: file('domestic-model'),
      otherMarketGlb: file('overseas-model'),
    })
    const onPick = vi.fn()
    const { rerender } = render(
      <ModelPicker assets={[logo]} siStyle="SI1.0" market="domestic" onPick={onPick} />,
    )
    const domestic = screen.getByRole('button', { name: '添加 影石 Insta360 始于敢想' })
    expect(within(domestic).getByRole('presentation').getAttribute('src')).toContain(
      'asset-33868330-domestic.webp',
    )
    rerender(<ModelPicker assets={[logo]} siStyle="SI1.0" market="overseas" onPick={onPick} />)
    expect(screen.queryByRole('button', { name: '添加 影石 Insta360 始于敢想' })).toBeNull()
    const overseas = screen.getByRole('button', { name: '添加 Insta360 Think Bold' })
    expect(within(overseas).getByRole('presentation').getAttribute('src')).toContain(
      'asset-33868330-overseas.webp',
    )
    fireEvent.click(overseas)
    expect(onPick).toHaveBeenCalledWith({ ...logo, name: 'Insta360 Think Bold' })
  })

  it('shows pictures and labels, searches, and keeps picking', () => {
    const onPick = vi.fn()
    render(<ModelPicker assets={catalog} siStyle="SI2.0" onPick={onPick} />)

    const panel = screen.getByRole('region', { name: '添加模型' })
    expect(within(panel).queryByText('1.8米配件柜')).toBeNull()
    expect(within(panel).queryByText('消防栓箱')).toBeNull()
    const leggy = screen.getByRole('button', { name: '添加 1.8米亮脚中岛桌 · 变体' })
    expect(within(leggy).getByText('同类参考图')).toBeTruthy()
    expect(within(leggy).getByRole('presentation').getAttribute('src')).toBe(
      '/api/v1/files/island?w=160',
    )
    const screenCard = screen.getByRole('button', { name: '添加 广告机 · 变体' })
    expect(within(screenCard).getByText('占位')).toBeTruthy()
    expect(within(screenCard).getByText(/1690 × 50 × 958 mm/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('搜索模型'), { target: { value: 'Insta360' } })
    expect(screen.queryByRole('button', { name: '添加 广告机 · 变体' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '添加 影石 Insta360' }))
    expect(onPick).toHaveBeenCalledWith({ ...catalog[4], name: '影石 Insta360' })
    expect(screen.getByText('已添加')).toBeTruthy()
  })

  it('uses the names from 模型选用表, hides retired models and tells twins apart', () => {
    const named = [
      asset('asset-11', '产品展示台', '非标陈列', {
        name: '0.6米产品展示台',
        variant: 'X5',
        function: 'display_stand',
      }),
      asset('asset-12', '产品展示台', '非标陈列', {
        name: '0.6米产品展示台',
        variant: '空台',
        function: 'display_stand',
      }),
      asset('asset-13', '广告机', '非标陈列', { name: '75寸横屏广告机', retired: true }),
    ]
    const onPick = vi.fn()
    render(<ModelPicker assets={named} siStyle="SI1.0" onPick={onPick} />)

    const twins = screen.getAllByRole('button', { name: '添加 0.6米产品展示台' })
    expect(twins.map((b) => within(b).getByText(/mm/).textContent)).toEqual([
      'X5 · 1800 × 1000 × 900 mm',
      '空台 · 1800 × 1000 × 900 mm',
    ])
    expect(screen.queryByText('75寸横屏广告机')).toBeNull()
    const group = screen.getByRole('heading', { name: /^中岛桌/ }).parentElement!
    expect(within(group).getAllByRole('button')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('搜索模型'), { target: { value: '展示台' } })
    expect(within(group).getAllByRole('button')).toHaveLength(2)
    fireEvent.click(twins[0]!)
    expect(onPick).toHaveBeenCalledWith(named[0])
    expect(named[0]?.function).toBe('display_stand')
    expect(pickableSections(named, 'SI1.0')[0]?.assets.map((a) => a.id)).toEqual([
      'asset-11',
      'asset-12',
    ])
  })

  it('lists the categories in the order the user chose, icons and sections alike', () => {
    const storage = asset('asset-9', '1.8米边桌储物柜', '软装道具', {
      siFamily: 'SI1.0',
      function: 'storage',
    })
    render(<ModelPicker assets={[...catalog, storage]} siStyle="SI1.0" onPick={vi.fn()} />)
    const order = [
      '中岛桌',
      '开箱桌',
      '收银',
      '配件柜',
      '储物柜',
      '坐凳',
      '屏幕',
      '灯箱',
      '标识',
      '其他',
    ]
    const jump = screen.getByRole('toolbar', { name: '按类别跳到' })
    expect(
      within(jump)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(order)
    // The sections that have models appear in that same order (储物柜 sits before 坐凳).
    const headings = [...document.querySelectorAll('.model-section h5')].map((h) =>
      h.textContent?.replace(/\d+$/, ''),
    )
    expect(headings).toEqual(order.filter((label) => headings.includes(label)))
    expect(headings.indexOf('储物柜')).toBeLessThan(headings.indexOf('坐凳'))
  })

  it('keeps the clicked icon lit while the list scrolls, even where it cannot reach the top', () => {
    vi.useFakeTimers()
    try {
      render(<ModelPicker assets={catalog} siStyle="SI1.0" onPick={vi.fn()} />)
      const list = document.querySelector<HTMLElement>('.model-list') as HTMLElement
      const lit = () => document.querySelector('.model-jump-cell[aria-current="true"]')?.textContent
      // jsdom has no layout: fake a list that is scrolled to its very end.
      Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 })
      Object.defineProperty(list, 'clientHeight', { configurable: true, value: 400 })
      const scrollTo = vi.fn()
      list.scrollTo = scrollTo

      // The list ends in the last section (标识), so scrolling alone lights it up ...
      list.scrollTop = 600
      fireEvent.scroll(list)
      expect(lit()).toBe('标识')
      // ... but clicking an icon wins over the scroll events its own scrolling causes.
      fireEvent.click(screen.getByRole('button', { name: '中岛桌' }))
      expect(scrollTo).toHaveBeenCalled()
      list.scrollTop = 580
      fireEvent.scroll(list)
      expect(lit()).toBe('中岛桌')
      // Once the list stops, the highlight follows the list again; a wheel takes over at once.
      act(() => {
        vi.advanceTimersByTime(500)
      })
      list.scrollTop = 600
      fireEvent.scroll(list)
      expect(lit()).toBe('标识')
      fireEvent.click(screen.getByRole('button', { name: '中岛桌' }))
      fireEvent.wheel(list)
      list.scrollTop = 600
      fireEvent.scroll(list)
      expect(lit()).toBe('标识')
    } finally {
      vi.useRealTimers()
    }
  })

  it('splits signage into 灯箱 and 标识 and jumps to a section', () => {
    render(<ModelPicker assets={catalog} siStyle="SI1.0" onPick={vi.fn()} />)
    // Both the jump cell and the section title carry the label.
    expect(screen.getAllByText('灯箱').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('标识').length).toBeGreaterThanOrEqual(2)
    const lightbox = screen.getByRole('button', { name: '灯箱' })
    expect(lightbox).toBeTruthy()
    fireEvent.click(lightbox)
    expect(lightbox.getAttribute('aria-current')).toBe('true')
  })
})
