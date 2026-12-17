import { z } from 'zod'
import { ShopTypeSchema, SiStyleSchema } from './enums.ts'
import { isSimplePolygon, polygonArea } from './geometry/index.ts'
import { PointSchema, SegmentSchema } from './schemas/common.ts'

export const similarCaseIndexId = '43af603c-7f5c-4dc4-98d2-741a950d37a5'

const boundary = z
  .array(PointSchema)
  .min(3)
  .max(200)
  .refine((points) => polygonArea(points) >= 1 && isSimplePolygon(points))

export const SimilarCaseOpeningSchema = SegmentSchema.extend({
  kind: z.enum(['main', 'open']),
})
export const SimilarCaseShellSchema = z.object({
  boundary,
  obstacles: z.array(z.array(PointSchema).min(3).max(100)).max(100).nullable(),
  openings: z.array(SimilarCaseOpeningSchema).max(100).nullable(),
})

const media = z.object({ fileId: z.uuid(), page: z.number().int().positive() })
const pixels = z.number().int().positive().max(100_000)
export const SimilarCasePlanCalibrationSchema = z
  .object({
    mmPerPixel: z.number().positive(),
    originPx: z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
    imageSizePx: z.tuple([pixels, pixels]),
  })
  .refine(({ originPx: [x, y], imageSizePx: [width, height] }) => x < width && y < height)
export const SimilarCaseSchema = SimilarCaseShellSchema.extend({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(180),
  shopType: ShopTypeSchema,
  si: SiStyleSchema.nullable(),
  plan: media.extend({ calibration: SimilarCasePlanCalibrationSchema.optional() }),
  renders: z.array(media).max(3),
})

export const SimilarCaseIndexSchema = z.object({
  version: z.literal(1),
  cases: z.array(SimilarCaseSchema),
})
export type SimilarCase = z.infer<typeof SimilarCaseSchema>
export type SimilarCaseShell = z.infer<typeof SimilarCaseShellSchema>
export type SimilarCaseOpening = z.infer<typeof SimilarCaseOpeningSchema>
