import type { AiModel } from '@store/shared'
import type { AppConfig } from '../config/env.ts'

export type ModelSpec = AiModel & { apiModel: string }
// Keep the model ID used by existing gateway conversation records.
export const COMPANY_GATEWAY_MODEL_ID = 'company-si-rules'
export const LOCAL_MODEL_ID = 'local'

const local: ModelSpec = {
  id: LOCAL_MODEL_ID,
  label: '本地矢量识别',
  provider: 'local',
  apiModel: 'local',
  purposes: ['recognition'],
  vision: false,
  overseas: false,
  price: null,
}

function gateway(ai: AppConfig['ai']): ModelSpec {
  return {
    id: COMPANY_GATEWAY_MODEL_ID,
    label: 'AI 接口（' + ai.gatewayModel + '）',
    provider: 'company-gateway',
    apiModel: ai.gatewayModel,
    purposes: ['agent', 'recognition'],
    vision: true,
    overseas: false,
    price: null,
  }
}

export function findModel(id: string, ai: AppConfig['ai']): ModelSpec | undefined {
  return id === COMPANY_GATEWAY_MODEL_ID ? gateway(ai) : id === LOCAL_MODEL_ID ? local : undefined
}

export function availableModels(ai: AppConfig['ai']): ModelSpec[] {
  return ai.gatewayApiKey && ai.gatewayBaseUrl ? [local, gateway(ai)] : [local]
}

export function toAiModel(spec: ModelSpec): AiModel {
  const { id, label, provider, purposes, vision, overseas, price } = spec
  return { id, label, provider, purposes, vision, overseas, price }
}
