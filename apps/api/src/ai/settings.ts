import type { AiSettings, AiSettingsUpdate } from '@store/shared'
import type { AppConfig } from '../config/env.ts'
import { AppError } from '../lib/app-error.ts'
import { LOCAL_MODEL_ID, COMPANY_GATEWAY_MODEL_ID } from './models.ts'

/** Model choices are derived from the one configured gateway. Historical records remain readable. */
export function readSettings(ai: AppConfig['ai']): AiSettings {
  const configured = Boolean(ai.gatewayApiKey && ai.gatewayBaseUrl)
  return {
    agentModel: configured ? COMPANY_GATEWAY_MODEL_ID : null,
    recognitionModel: LOCAL_MODEL_ID,
    recognitionFallback: null,
    recognitionCloud: configured,
  }
}

export function writeSettings(
  db: Database,
  ai: AppConfig['ai'],
  patch: AiSettingsUpdate,
): AiSettings {
  const settings = readSettings(ai)
  if (Object.entries(patch).some(([key, value]) => settings[key as keyof AiSettings] !== value)) {
    throw new AppError('VALIDATION_FAILED', '工作台统一使用公司网关，请在 AI 设置中修改网关配置')
  }
  return settings
}
