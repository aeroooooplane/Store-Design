import { innerPictureEdition } from '@store/shared'
import { AppError } from '../../lib/app-error.ts'
import { readFile } from 'node:fs/promises'
import type { DisplayEdits, DisplayRules, DisplayTable, SiStyle } from '@store/shared'
import type { StorageRoots } from '../../lib/storage.ts'
import { resolveStoredFile } from '../../lib/storage.ts'
import { deckImage } from './deck.ts'
import type { InnerTrayImages } from './deck.ts'
import { DISPLAY_RESOURCE_DIR } from './workbook.ts'

// Exact module pictures cropped from the archived guide; identifiers are never used as paths.
const MODULES = {
  '2026-11-05': new Set([
    'A2',
    'A3',
    'A4',
    'A7',
    'A8',
    'C1',
    'C4',
    'D4',
    'D7',
    'D9',
    'D11',
    'D12',
    'D13',
    'D16',
  ]),
  legacy: new Set([
    'A1',
    'A2',
    'A3',
    'A4',
    'C1',
    'C2',
    'C3',
    'D1',
    'D2',
    'D3',
    'D4',
    'D6',
    'D7',
    'D8',
  ]),
  '2026': new Set([
    'A1',
    'A2',
    'A3',
    'A4',
    'A6',
    'A7',
    'A8',
    'C1',
    'C2',
    'C3',
    'C4',
    'D1',
    'D2',
    'D3',
    'D4',
    'D5',
    'D6',
    'D7',
    'D8',
    'D9',
    'D10',
    'D11',
    'D12',
    'D13',
    'D16',
    'D17',
  ]),
}

export async function innerTrayPicture(
  roots: StorageRoots,
  version: keyof typeof MODULES,
  id: string,
) {
  if (!MODULES[version].has(id)) throw new AppError('NOT_FOUND', '暂无对应的内嵌托盘配图')
  const folder = version === '2026' ? '系列配图20261123' : 'PPT配图20261105'
  const { file } = await resolveStoredFile(
    roots,
    'resource',
    `${DISPLAY_RESOURCE_DIR}/配件模块/${folder}/${version === '2026-11-05' ? '2026' : version}-${id}.png`,
  )
  return readFile(file)
}

/** Select the saved scheme, never the project default or a similarly named module in another SI. */
export async function loadInnerTrayImages(
  roots: StorageRoots,
  rules: DisplayRules,
  si: SiStyle,
  scheme: DisplayEdits['moduleScheme'],
  tables: DisplayTable[],
): Promise<InnerTrayImages> {
  const version = innerPictureEdition(rules, si, scheme)
  const result: InnerTrayImages = {
    title: version !== 'legacy' ? '2026版内嵌托盘' : '既有内嵌托盘方案',
    source:
      version === '2026-11-05'
        ? '内嵌托盘配件展示方案（11月5日版）'
        : version === '2026'
          ? '内嵌托盘配件展示方案（2026版确认稿）'
          : '既有指引 · 2026-10-13资源',
    ...(version === '2026'
      ? { sourceUrl: 'https://arashivision.feishu.cn/wiki/IDFTw6owmikmqckqxb6cBjUlnXe' }
      : {}),
    images: {},
  }
  const ids = new Set(
    tables.filter((table) => table.kind === 'island').flatMap((table) => table.modules),
  )
  for (const id of ids) {
    if (!MODULES[version].has(id)) continue
    try {
      result.images[id] = await deckImage(await innerTrayPicture(roots, version, id))
    } catch {
      // Keep the exact id visible with a missing-picture notice; never substitute another version.
    }
  }
  return result
}
