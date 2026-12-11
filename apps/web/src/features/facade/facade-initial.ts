import {
  FacadeSchema,
  isStraightFacade,
  facadeRun,
  facadeEdgeSize,
  facadeSpan,
  mToMm,
  mmToM,
  suggestedFacadeEdge,
} from '@store/shared'
import type { Facade, FacadeConfig, FacadeKind, Space } from '@store/shared'
import { initialFormDraft, parseFormDraft } from './facade-draft.ts'

export type Dimensions = Record<
  | 'offset'
  | 'width'
  | 'openingWidth'
  | 'clearHeight'
  | 'fasciaHeight'
  | 'screenInset'
  | 'screenWidth',
  string
>
type Settings = Pick<Facade, 'si1' | 'si2' | 'logoHeight'>

export function initialDraft(space: Space) {
  const facade = space.facade && isStraightFacade(space.facade) ? space.facade : undefined
  const run = facade && facadeRun(space.boundary, facade)
  const edge = run ? run.edge : suggestedFacadeEdge(space)
  const info = facadeEdgeSize(space, edge)
  const mm = (value: number) => String(mToMm(value))
  return {
    edge,
    dims: {
      offset: mm(run ? run.offset : 0),
      width: mm(run ? run.width : info.length),
      openingWidth: mm(facade?.openingWidth ?? info.openingWidth),
      fasciaHeight: mm(facade?.fasciaHeight ?? 0.6),
      clearHeight: mm(facade?.clearHeight ?? Math.max(0.1, space.height - 0.6)),
      screenInset: mm(facade?.screenInset ?? 0.05),
      screenWidth: facade?.screenWidth === undefined ? '' : mm(facade.screenWidth),
    },
    settings: {
      ...(facade?.si1 ? { si1: facade.si1 } : {}),
      ...(facade?.si2 ? { si2: facade.si2 } : {}),
      ...(facade?.logoHeight === undefined ? {} : { logoHeight: facade.logoHeight }),
    },
  }
}

export function parseFacade(space: Space, edge: number, dims: Dimensions, settings: Settings) {
  const metres = (key: keyof Dimensions) => (dims[key] === '' ? NaN : mmToM(Number(dims[key])))
  const span = facadeSpan(space.boundary, edge, metres('offset'), metres('width'))
  if (!span) return { error: '门头起点和总宽必须落在同一条直边上。' }
  const parsed = FacadeSchema.safeParse({
    ...span,
    thickness: space.facade && isStraightFacade(space.facade) ? space.facade.thickness : undefined,
    ...(settings.logoHeight === undefined ? {} : { logoHeight: settings.logoHeight }),
    ...(settings.si1?.grade || settings.si1?.preset ? { si1: settings.si1 } : {}),
    ...(settings.si2?.grade || settings.si2?.preset ? { si2: settings.si2 } : {}),
    openingWidth: metres('openingWidth'),
    clearHeight: metres('clearHeight'),
    fasciaHeight: metres('fasciaHeight'),
    screenInset: metres('screenInset'),
    ...(dims.screenWidth === '' ? {} : { screenWidth: metres('screenWidth') }),
  })
  if (!parsed.success)
    return {
      error: '检查尺寸。入口净宽和净高至少 100 mm，面高和填写的屏宽至少 50 mm，内退为 0–2000 mm。',
    }
  if (parsed.data.openingWidth > metres('width')) return { error: '入口净宽不能超过门头总宽。' }
  return { facade: parsed.data }
}

/** The same defaults and parsing used by the complete editor, without saving. */
export function initialFacade(space: Space, kind: FacadeKind): FacadeConfig | undefined {
  if (kind !== 'straight') return parseFormDraft(space, initialFormDraft(space, kind))
  const draft = initialDraft(space)
  return parseFacade(space, draft.edge, draft.dims, draft.settings).facade
}
