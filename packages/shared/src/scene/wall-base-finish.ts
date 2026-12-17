import type { SiStyle } from '../enums.ts'
import { DEFAULT_WALL_BASE_FINISH } from '../schemas/layout.ts'
import type { WallBaseFinish } from '../schemas/layout.ts'

/** The wall, facade body and SI aluminium base use the same visual sample per SI. */
export const SI_WALL_BASE_APPEARANCE = {
  // Approved matte silver (SI1) and star grey (SI2) digital samples.
  // PBR values approximate the manual sample; they are not construction specifications.
  'SI1.0': { color: '#999c9e', roughness: 0.37, metalness: 0.4 },
  'SI2.0': { color: '#717274', roughness: 0.36, metalness: 0.3 },
} as const

const MATTE_WHITE_GYPSUM = { color: '#f3f2ee', roughness: 0.93, metalness: 0 } as const

export function wallBaseFinishAppearance(
  si: SiStyle,
  finish: WallBaseFinish = DEFAULT_WALL_BASE_FINISH,
) {
  return finish === 'matte_white_gypsum' ? MATTE_WHITE_GYPSUM : SI_WALL_BASE_APPEARANCE[si]
}
