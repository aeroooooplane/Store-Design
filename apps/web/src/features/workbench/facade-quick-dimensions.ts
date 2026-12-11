import { FacadeConfigSchema, facadePlacementError, facadeRun, mToMm, mmToM } from '@store/shared'
import type { DoubleFacade, Facade, FacadeConfig, Space } from '@store/shared'

type Height = 'clearHeight' | 'fasciaHeight'

export function linkedFacadeHeight(face: Facade, field: Height, millimetres: number) {
  const top = mToMm(face.clearHeight + face.fasciaHeight)
  return {
    [field]: mmToM(millimetres),
    [field === 'clearHeight' ? 'fasciaHeight' : 'clearHeight']: mmToM(top - millimetres),
  }
}

export function linkedDoubleOpening(
  facade: DoubleFacade,
  side: 0 | 1,
  millimetres: number,
): DoubleFacade {
  const top = mToMm(doubleClearHeight(facade) + facade.fasciaHeight)
  const openings = [...facade.openings] as DoubleFacade['openings']
  openings[side] = { ...openings[side], clearHeight: mmToM(millimetres) }
  return {
    ...facade,
    openings,
    fasciaHeight: mmToM(top - mToMm(Math.max(...openings.map((slot) => slot.clearHeight)))),
  }
}

function doubleClearHeight(facade: DoubleFacade) {
  return Math.max(...facade.openings.map((slot) => slot.clearHeight))
}

export function linkedDoubleFascia(facade: DoubleFacade, millimetres: number): DoubleFacade | null {
  const bottom = doubleClearHeight(facade)
  const next = mmToM(mToMm(bottom + facade.fasciaHeight) - millimetres)
  // A different opening must keep its clearance when the shared fascia is edited.
  if (facade.openings.some((slot) => slot.clearHeight < bottom && slot.clearHeight > next))
    return null
  const resize = (slot: DoubleFacade['openings'][number]) =>
    slot.clearHeight === bottom ? { ...slot, clearHeight: next } : slot
  return {
    ...facade,
    fasciaHeight: mmToM(millimetres),
    openings: [resize(facade.openings[0]), resize(facade.openings[1])],
  }
}

export function facadeQuickError(space: Space, facade: FacadeConfig) {
  if (!FacadeConfigSchema.safeParse(facade).success)
    return '请核对尺寸。通行净高至少 100 mm，门楣或框架面高至少 50 mm。'
  if ('kind' in facade && facade.kind === 'island_hanging') {
    if (facade.top - facade.beamHeight < 0.1) return '框架下沿净高至少为 100 mm，请减小框架面高。'
  } else if ('kind' in facade && facade.kind === 'double') {
    if ((facade.logoHeight ?? 0) > facade.fasciaHeight) return 'LOGO 高度不能超过门楣面高。'
  } else {
    const faces = 'kind' in facade ? facade.faces : [facade]
    for (const face of faces) {
      const span = facadeRun(space.boundary, face)
      if (span && face.openingWidth > span.width + 0.001) return '入口净宽不能超过门头总宽。'
      if ((face.logoHeight ?? 0) > face.fasciaHeight) return 'LOGO 高度不能超过门楣面高。'
    }
  }
  return facadePlacementError(space, facade) ?? ''
}
