import { describe, expect, it } from 'vitest'
import { SpaceSchema } from '@store/shared'
import type { Point, SimilarCase } from '@store/shared'
import { caseQuery, prepareCases, rankCases } from './matching.ts'

const outline: [number, number][] = [
  [0, 0],
  [9, 0],
  [9, 6],
  [5, 6],
  [5, 4],
  [0, 4],
]
const column: [number, number][] = [
  [2, 1],
  [2.5, 1],
  [2.5, 1.5],
  [2, 1.5],
]
const plan = { fileId: '43af603c-7f5c-4dc4-98d2-741a950d37a5', page: 1 }
const example = (id: string, update: Partial<SimilarCase> = {}): SimilarCase => ({
  id,
  name: id,
  shopType: 'side_hall',
  si: 'SI2.0',
  boundary: outline,
  obstacles: [column],
  openings: [{ kind: 'main', a: [6, 6], b: [8, 6] }],
  plan,
  renders: [],
  ...update,
})
const query = (update: Partial<ReturnType<typeof SpaceSchema.parse>> = {}) =>
  caseQuery(
    SpaceSchema.parse({
      schemaVersion: 1,
      height: 3.2,
      boundary: outline,
      obstacles: [
        { kind: 'column', polygon: column },
        {
          kind: 'fixed',
          polygon: [
            [3, 1],
            [4, 1],
            [4, 2],
            [3, 2],
          ],
          addedLater: true,
        },
      ],
      entrances: [{ kind: 'main', a: [6, 6], b: [8, 6] }],
      ...update,
    }),
    'side_hall',
    'SI2.0',
  )!

describe('similar case ranking', () => {
  it('aligns translated, rotated and mirrored plans while keeping actual size', () => {
    const moved = ([x, y]: Point): [number, number] => [22 + y, 15 + x]
    const ranked = rankCases(
      query(),
      prepareCases([
        example('mirrored', {
          boundary: outline.map(moved),
          obstacles: [column.map(moved)],
          openings: [{ kind: 'main', a: moved([6, 6]), b: moved([8, 6]) }],
        }),
      ]),
    )
    expect(ranked).toHaveLength(1)
    expect(ranked[0]?.reflected).toBe(true)
    expect(ranked[0]?.score).toBeCloseTo(1)
    expect(ranked[0]?.example.size.major).toBeCloseTo(9)
    expect(ranked[0]?.example.size.minor).toBeCloseTo(6)
  })

  it('uses shell evidence and excludes added fixtures from matching', () => {
    const ranked = rankCases(
      query(),
      prepareCases([
        example('unknown', { obstacles: null, openings: null }),
        example('different', { obstacles: [], openings: [] }),
        example('verified'),
      ]),
    )
    expect(ranked.map(({ item }) => item.id)).toEqual(['verified', 'unknown', 'different'])
    expect(ranked[0]?.obstacleFit).toBeCloseTo(1)
    expect(ranked[1]?.obstacleFit).toBeNull()
    expect(ranked[2]?.obstacleFit).toBe(0)
  })

  it('filters different site forms by default, prefers same SI and never pads beyond three', () => {
    const library = prepareCases([
      example('other-type', { shopType: 'island' }),
      example('different-si', { si: 'SI1.0' }),
      example('same-si', { obstacles: null }),
    ])
    expect(rankCases(query(), library).map(({ item }) => item.id)).toEqual([
      'same-si',
      'different-si',
    ])
    expect(rankCases(query(), library, true).map(({ item }) => item.id)).toEqual([
      'same-si',
      'different-si',
      'other-type',
    ])
    expect(
      rankCases(query(), prepareCases(Array.from({ length: 7 }, (_, i) => example(String(i))))),
    ).toHaveLength(3)
  })

  it('rejects a scale mismatch and allows the same footprint for explicitly unverified scale', () => {
    const library = prepareCases([
      example('large', {
        boundary: outline.map(([x, y]) => [x * 2, y * 2]),
        obstacles: null,
        openings: null,
      }),
    ])
    expect(rankCases(query(), library)).toEqual([])
    const unverified = query({
      calibration: { verified: false, method: 'llm', reference: '待核准' },
    })
    expect(unverified.scaled).toBe(false)
    expect(rankCases(unverified, library)[0]?.shape).toBeCloseTo(1)
  })
})
