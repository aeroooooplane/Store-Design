import type { Database } from '@store/database'
import type { AiPurpose } from '@store/shared'
import type { AppConfig } from '../config/env.ts'
import { AppError } from '../lib/app-error.ts'
import { readOpenAiStream, readResponsesStream, responsesText } from './chat-stream.ts'
import type { OpenAiResponse, ResponsesResult } from './chat-stream.ts'
import { assertBudget, recordUsage } from './budget.ts'
import { findModel, COMPANY_GATEWAY_MODEL_ID } from './models.ts'
import { readGatewayAi } from './company-gateway.ts'
import type { ModelSpec } from './models.ts'

/** A picture handed to a vision model, base64 without the data: prefix. */
export interface ChatImage {
  mediaType: 'image/png' | 'image/jpeg'
  base64: string
}

/** A function the model may call; `parameters` is a JSON schema object. */
export interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ToolCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  images?: ChatImage[]
  /** The calls an assistant message made. */
  toolCalls?: ToolCall[]
  /** The call a tool message answers. */
  toolCallId?: string
  /** Exact gateway output for the current tool chain, never persisted. */
  responseItems?: NonNullable<ResponsesResult['output']>
}

export interface ChatRequest {
  purpose: AiPurpose
  modelId: string
  messages: ChatMessage[]
  tools?: ToolSpec[]
  /** Ask for a JSON object (vendors that support it); the caller still parses and validates. */
  json?: boolean
  maxTokens?: number
  temperature?: number
  /** What this call belongs to, for the usage ledger. */
  ref?: { type: string; id: string }
  signal?: AbortSignal
  onText?: (delta: string) => void
}

export interface ChatResult {
  text: string
  toolCalls: ToolCall[]
  tokensIn: number
  tokensOut: number
  costCny: number
  model: string
  responseItems?: NonNullable<ResponsesResult['output']>
}

const TIMEOUT_MS = 120_000
const DEFAULT_MAX_TOKENS = 4096

function upstream(spec: ModelSpec, detail: string): AppError {
  return new AppError('UPSTREAM_FAILED', `模型「${spec.label}」调用失败：${detail}`)
}

/** Tool arguments arrive as text; something unparseable is kept for the record, not dropped. */
function parseArguments(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>
  if (typeof raw !== 'string' || !raw.trim()) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return { _raw: raw }
  }
}

async function post<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  spec: ModelSpec,
  signal?: AbortSignal,
  readStream?: (response: Response) => Promise<T>,
): Promise<{ data: T; streamed: boolean }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  const abort = () => controller.abort()
  if (signal?.aborted) abort()
  else signal?.addEventListener('abort', abort, { once: true })
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: 'error',
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw upstream(spec, 'HTTP ' + response.status)
    }
    if (readStream && response.headers.get('content-type')?.includes('text/event-stream')) {
      return { data: await readStream(response), streamed: true }
    }
    const text = await response.text()
    try {
      return { data: JSON.parse(text) as T, streamed: false }
    } catch {
      throw upstream(spec, '返回的不是 JSON')
    }
  } catch (error) {
    if (error instanceof AppError) throw error
    if (controller.signal.aborted) throw upstream(spec, signal?.aborted ? '已取消' : '超时')
    throw upstream(spec, error instanceof Error ? error.message : String(error))
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

interface RawResult {
  responseItems?: NonNullable<ResponsesResult['output']>
  text: string
  toolCalls: ToolCall[]
  tokensIn: number
  tokensOut: number
}

function responseInput(messages: ChatMessage[]): object[] {
  const input: object[] = []
  for (const message of messages) {
    if (message.responseItems) {
      input.push(...message.responseItems)
      continue
    }
    if (message.role === 'tool') {
      input.push({
        type: 'function_call_output',
        call_id: message.toolCallId,
        output: message.content,
      })
      continue
    }
    if (message.images?.length) {
      input.push({
        role: message.role,
        content: [
          { type: 'input_text', text: message.content },
          ...message.images.map(({ mediaType, base64 }) => ({
            type: 'input_image',
            detail: 'auto',
            image_url: 'data:' + mediaType + ';base64,' + base64,
          })),
        ],
      })
    } else if (message.content || !message.toolCalls?.length) {
      input.push({ role: message.role, content: message.content })
    }
    input.push(
      ...(message.toolCalls ?? []).map((call) => ({
        type: 'function_call',
        call_id: call.id,
        name: call.name,
        arguments: JSON.stringify(call.arguments),
      })),
    )
  }
  return input
}
async function responses(
  spec: ModelSpec,
  key: string,
  baseUrl: string,
  request: ChatRequest,
): Promise<RawResult> {
  const onText = request.onText
  const { data, streamed } = await post<ResponsesResult>(
    baseUrl + '/responses',
    { authorization: 'Bearer ' + key },
    {
      model: spec.apiModel,
      input: responseInput(request.messages),
      ...(request.json ? { text: { format: { type: 'json_object' } } } : {}),
      ...(request.tools?.length
        ? {
            tools: request.tools.map((tool) => ({ type: 'function', ...tool, strict: false })),
            parallel_tool_calls: false,
            include: ['reasoning.encrypted_content'],
          }
        : {}),
      max_output_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
      store: false,
      ...(onText ? { stream: true } : {}),
    },
    spec,
    request.signal,
    onText && ((response) => readResponsesStream(response, onText)),
  )
  if (data.error || (data.status && data.status !== 'completed')) throw upstream(spec, '未完成回复')
  const text = responsesText(data)
  const toolCalls = (request.tools?.length ? (data.output ?? []) : []).flatMap((item) =>
    item.type === 'function_call' && item.call_id && item.name
      ? [{ id: item.call_id, name: item.name, arguments: parseArguments(item.arguments) }]
      : [],
  )
  if (!text && !toolCalls.length) throw upstream(spec, '没有返回文字或完整工具调用')
  if (!streamed && text) onText?.(text)
  return {
    text,
    toolCalls,
    ...(toolCalls.length && data.output ? { responseItems: data.output } : {}),
    tokensIn: data.usage?.input_tokens ?? 0,
    tokensOut: data.usage?.output_tokens ?? 0,
  }
}

async function chatCompletions(
  spec: ModelSpec,
  key: string,
  baseUrl: string,
  request: ChatRequest,
): Promise<RawResult> {
  const onText = request.onText
  const deepSeek = new URL(baseUrl).hostname === 'api.deepseek.com'
  const { data, streamed } = await post<OpenAiResponse>(
    baseUrl + '/chat/completions',
    { authorization: 'Bearer ' + key },
    {
      model: spec.apiModel,
      messages: request.messages.map((message) => ({
        role: message.role,
        content: message.images?.length
          ? [
              { type: 'text', text: message.content },
              ...message.images.map(({ mediaType, base64 }) => ({
                type: 'image_url',
                image_url: { url: 'data:' + mediaType + ';base64,' + base64 },
              })),
            ]
          : message.content,
        ...(message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
        ...(message.toolCalls?.length
          ? {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: 'function',
                function: { name: call.name, arguments: JSON.stringify(call.arguments) },
              })),
            }
          : {}),
      })),
      ...(request.tools?.length
        ? { tools: request.tools.map((tool) => ({ type: 'function', function: tool })) }
        : {}),
      ...(request.json ? { response_format: { type: 'json_object' } } : {}),
      // DeepSeek thinking mode requires extra reasoning history on tool calls.
      ...(deepSeek ? { thinking: { type: 'disabled' } } : {}),
      max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(onText ? { stream: true, stream_options: { include_usage: true } } : {}),
    },
    spec,
    request.signal,
    onText && ((response) => readOpenAiStream(response, onText)),
  )
  const message = data.choices?.[0]?.message
  const text = message?.content ?? ''
  const toolCalls = (request.tools?.length ? (message?.tool_calls ?? []) : []).flatMap((call) =>
    call.id && call.function?.name
      ? [
          {
            id: call.id,
            name: call.function.name,
            arguments: parseArguments(call.function.arguments),
          },
        ]
      : [],
  )
  if (!text && !toolCalls.length) throw upstream(spec, '没有返回文字或完整工具调用')
  if (!streamed && text) onText?.(text)
  return {
    text,
    toolCalls,
    tokensIn: data.usage?.prompt_tokens ?? 0,
    tokensOut: data.usage?.completion_tokens ?? 0,
  }
}

/**
 * One call to a remote model: checks today's budget first, then books the actual tokens. The
 * local recogniser is not a chat model and never comes through here.
 */
export async function chat(
  db: Database,
  config: AppConfig,
  request: ChatRequest,
): Promise<ChatResult> {
  return chatWithGateway(db, await readGatewayAi(db, config.ai), request)
}

/** Keep tool calls in the same turn on the gateway that received the original request. */
export async function chatWithGateway(
  db: Database,
  ai: AppConfig['ai'],
  request: ChatRequest,
): Promise<ChatResult> {
  const spec = findModel(COMPANY_GATEWAY_MODEL_ID, ai)
  if (!spec || !ai.gatewayApiKey || !ai.gatewayBaseUrl) {
    throw new AppError('VALIDATION_FAILED', '请在设置中配置 AI 的 API 地址和 Key')
  }
  await assertBudget(db, ai.dailyBudgetCny)
  const protocol = ai.gatewayProtocol ?? 'auto'
  const useChatCompletions =
    protocol === 'chat-completions' ||
    (protocol === 'auto' && new URL(ai.gatewayBaseUrl).hostname === 'api.deepseek.com')
  const send = useChatCompletions ? chatCompletions : responses
  const raw = await send(spec, ai.gatewayApiKey, ai.gatewayBaseUrl, request)
  const cost = 0
  await recordUsage(db, {
    purpose: request.purpose,
    provider: spec.provider,
    model: spec.id,
    tokensIn: raw.tokensIn,
    tokensOut: raw.tokensOut,
    costCny: cost,
    ...(request.ref ? { refType: request.ref.type, refId: request.ref.id } : {}),
  })
  return { ...raw, costCny: cost, model: spec.id }
}
