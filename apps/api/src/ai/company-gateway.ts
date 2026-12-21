import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { access, link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { schema } from '@store/database'
import type { Database } from '@store/database'
import { GatewayProtocolSchema } from '@store/shared'
import type { CompanyGateway, CompanyGatewayUpdate } from '@store/shared'
import { z } from 'zod'
import type { AppConfig } from '../config/env.ts'
import { AppError } from '../lib/app-error.ts'

const settingKey = 'ai.agent.company-gateway'
const { appSettings } = schema
const StoredGateway = z.object({
  baseUrl: z.string(),
  model: z.string(),
  protocol: GatewayProtocolSchema.optional(),
  credential: z.string().optional(),
  credentials: z.record(z.string(), z.string()).optional(),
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

function parseBaseUrl(value: string): URL | null {
  const base = URL.parse(value)
  if (
    !base ||
    base.protocol !== 'https:' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !/^[/a-zA-Z0-9_.~-]+$/.test(base.pathname)
  ) {
    return null
  }
  return base
}

function savedCredentials(
  saved: z.infer<typeof StoredGateway> | undefined,
): Record<string, string> {
  const credentials = { ...saved?.credentials }
  // Older records stored one encrypted key beside the active URL.
  const origin = saved && parseBaseUrl(saved.baseUrl)?.origin
  if (origin && saved?.credential) credentials[origin] ??= saved.credential
  return credentials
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
  const active = saved && parseBaseUrl(saved.baseUrl)
  if (!saved || !active) return ai
  const credential = savedCredentials(saved)[active.origin]
  const defaultOrigin = ai.gatewayBaseUrl && parseBaseUrl(ai.gatewayBaseUrl)?.origin
  return {
    ...ai,
    gatewayBaseUrl: active.origin + active.pathname.replace(/\/+$/, ''),
    gatewayModel: saved.model,
    gatewayProtocol: saved.protocol,
    gatewayApiKey: credential
      ? await unseal(ai, credential)
      : active.origin === defaultOrigin
        ? ai.gatewayApiKey
        : undefined,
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
    protocol: ai.gatewayProtocol ?? 'auto',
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
  const base = parseBaseUrl(patch.baseUrl)
  if (!base) throw new AppError('VALIDATION_FAILED', '请填写有效的 HTTPS API 地址')
  const baseUrl = base.origin + base.pathname.replace(/\/+$/, '')
  const credential = patch.apiKey ? await seal(config.ai, patch.apiKey) : undefined
  await db.transaction(async (tx) => {
    await tx.insert(appSettings).values({ key: settingKey, value: {} }).onConflictDoNothing()
    const [row] = await tx
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, settingKey))
      .for('update')
    const stored = StoredGateway.safeParse(row?.value)
    const saved = stored.success ? stored.data : undefined
    const credentials = savedCredentials(saved)
    if (credential) credentials[base.origin] = credential
    const protocol =
      patch.protocol ?? (baseUrl === saved?.baseUrl ? saved?.protocol : undefined) ?? 'auto'
    await tx
      .update(appSettings)
      .set({ value: { baseUrl, model: patch.model, protocol, credentials }, updatedAt: new Date() })
      .where(eq(appSettings.key, settingKey))
  })
  return gatewayStatus(config, await readGatewayAi(db, config.ai))
}
