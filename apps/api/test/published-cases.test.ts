import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { similarCaseIndexId } from '@store/shared'
import { expect, it } from 'vitest'
import { findPublishedCaseFile } from '../src/modules/files/published-cases.ts'

it('reads only published, hash-named case media and the canonical case index', async () => {
  const storage = await mkdtemp(path.join(tmpdir(), 'published-cases-'))
  const roots = { storage, resource: storage }
  const picture = '00000000-1111-4222-8333-444455556666'
  const unknown = '11111111-1111-4111-8111-111111111111'
  const sha256 = 'a'.repeat(64)
  try {
    expect(await findPublishedCaseFile(roots, picture)).toBeNull()
    const directory = path.join(storage, 'similar-cases')
    await mkdir(directory)
    const manifest = path.join(directory, 'published.json')
    const install = (assets: Record<string, { sha256: string; suffix: string }>) =>
      writeFile(manifest, JSON.stringify({ assets }))
    await install({
      [similarCaseIndexId]: { sha256, suffix: 'json' },
      [picture]: { sha256, suffix: 'png' },
      [unknown]: { sha256, suffix: 'json' },
    })
    expect(await findPublishedCaseFile(roots, picture)).toMatchObject({
      storageKey: 'similar-cases/' + sha256 + '.png',
      contentType: 'image/png',
    })
    expect(await findPublishedCaseFile(roots, similarCaseIndexId)).toMatchObject({
      contentType: 'application/json; charset=utf-8',
    })
    expect(await findPublishedCaseFile(roots, unknown)).toBeNull()
    await install({ [picture]: { sha256: '../../inventory', suffix: 'png' } })
    expect(await findPublishedCaseFile(roots, picture)).toBeNull()
  } finally {
    await rm(storage, { recursive: true, force: true })
  }
})
