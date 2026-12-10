import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { access, link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { eq, sql } from 'drizzle-orm'
import { schema } from '@store/database'
import type { Database } from '@store/database'
import type { CompanyGateway, CompanyGatewayUpdate } from '@store/shared'
import { z } from 'zod'
import type { AppConfig } from '../config/env.ts'
import { AppError } from '../lib/app-error.ts'

const settingKey = 'ai.agent.company-gateway'
const { appSettings } = schema
const StoredGateway = z.object({
  baseUrl: z.string(),
  model: z.string(),
  credential: z.string().optional(),
})
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

export function canEditCompanyGateway(config: AppConfig): boolean {
  return (
    config.nodeEnv !== 'production' &&
    loopbackHosts.has(config.host) &&
    loopbackHosts.has(new URL(config.webOrigin).hostname)
  )
}

export function authorizeGatewayUpdate(
  config: AppConfig,
  request: { ip: string; headers: { origin?: string; host?: string } },
): void {
  const web = new URL(config.webOrigin)
  const origin = request.headers.origin ? URL.parse(request.headers.origin) : null
  const sameLocalSite =
    origin &&
    origin.protocol === web.protocol &&
    origin.port === web.port &&
    loopbackHosts.has(origin.hostname) &&
    origin.host === request.headers.host
  if (
    !canEditCompanyGateway(config) ||
    !sameLocalSite ||
    !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.ip)
  ) {
    throw new AppError('FORBIDDEN', '请在本机工作台中修改 AI 配置')
  }
}

function normalizeBaseUrl(value: string, ai: AppConfig['ai']): string | null {
  if (!ai.gatewayBaseUrl || !URL.canParse(value)) return null
  const base = new URL(value)
  const trusted = new URL(ai.gatewayBaseUrl)
  const route = base.pathname.replace(/\/+$/, '')
  if (
    base.origin !== trusted.origin ||
    base.protocol !== 'https:' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !/^\/(?:[a-zA-Z0-9_-]+\/)*v[1-9][0-9]*$/.test(route)
  )
    return null
  return base.origin + route
}

function encryptionPath(ai: AppConfig['ai']): string {
  return path.join(ai.gatewayPrivateDir, 'gateway-encryption.key')
}

async function keyForWrite(ai: AppConfig['ai']): Promise<Buffer> {
  const destination = encryptionPath(ai)
  try {
    return await readFile(destination)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
  }
  await mkdir(ai.gatewayPrivateDir, { recursive: true, mode: 0o700 })
  const temporary = path.join(ai.gatewayPrivateDir, randomUUID() + '.tmp')
  await writeFile(temporary, randomBytes(32), { flag: 'wx', mode: 0o600 })
  try {
    await link(temporary, destination)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
  } finally {
    await unlink(temporary)
  }
  return readFile(destination)
}

async function seal(ai: AppConfig['ai'], apiKey: string): Promise<string> {
  const key = await keyForWrite(ai)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
}

async function unseal(ai: AppConfig['ai'], credential: string): Promise<string | undefined> {
  try {
    const key = await readFile(encryptionPath(ai))
    const bytes = Buffer.from(credential, 'base64')
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    decipher.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
  } catch {
    // An imported database may not have this machine's encryption key. Ask for a new API key.
    return undefined
  }
}

export async function readGatewayAi(db: Database, ai: AppConfig['ai']): Promise<AppConfig['ai']> {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, settingKey))
  const stored = StoredGateway.safeParse(row?.value)
  const saved = stored.success ? stored.data : undefined
  const baseUrl = saved && normalizeBaseUrl(saved.baseUrl, ai)
  const active = baseUrl ? saved : undefined
  return {
    ...ai,
    gatewayBaseUrl: baseUrl || ai.gatewayBaseUrl,
    gatewayModel: active?.model ?? ai.gatewayModel,
    gatewayApiKey: active?.credential ? await unseal(ai, active.credential) : ai.gatewayApiKey,
  }
}

export async function gatewayStatus(
  config: AppConfig,
  ai: AppConfig['ai'],
): Promise<CompanyGateway> {
  const hasRuleIndex = ai.siRulesIndexPath
    ? await access(ai.siRulesIndexPath).then(
        () => true,
        () => false,
      )
    : false
  return {
    baseUrl: ai.gatewayBaseUrl ?? '',
    model: ai.gatewayModel,
    hasKey: Boolean(ai.gatewayApiKey),
    hasRuleIndex,
    editable: canEditCompanyGateway(config),
  }
}

export async function saveCompanyGateway(
  db: Database,
  config: AppConfig,
  patch: CompanyGatewayUpdate,
): Promise<CompanyGateway> {
  const baseUrl = normalizeBaseUrl(patch.baseUrl, config.ai)
  if (!baseUrl) throw new AppError('VALIDATION_FAILED', '请填写与后端预设网关同域的 HTTPS 版本地址')
  const value = {
    baseUrl,
    model: patch.model,
    ...(patch.apiKey ? { credential: await seal(config.ai, patch.apiKey) } : {}),
  }
  await db
    .insert(appSettings)
    .values({ key: settingKey, value })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: sql`${appSettings.value} || excluded.value`, updatedAt: new Date() },
    })
  return gatewayStatus(config, await readGatewayAi(db, config.ai))
}
