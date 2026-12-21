import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CompanyGatewaySchema, GatewayProtocolSchema } from '@store/shared'
import type { AiOverview, CompanyGateway } from '@store/shared'
import { api, unwrap } from '../../api/client.ts'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { aiKeys } from './queries.ts'

export function CompanyGatewaySettings({ gateway }: { gateway: CompanyGateway }) {
  const client = useQueryClient()
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const baseUrl = fields.get('baseUrl')
    const model = fields.get('model')
    const apiKey = fields.get('apiKey')
    const protocol = GatewayProtocolSchema.safeParse(fields.get('protocol'))
    if (typeof baseUrl !== 'string' || typeof model !== 'string' || !protocol.success) return
    setPending(true)
    setSaved(false)
    setError(null)
    try {
      const result = CompanyGatewaySchema.parse(
        unwrap(
          await api.PATCH('/api/v1/ai/company-gateway', {
            body: {
              baseUrl,
              model,
              protocol: protocol.data,
              ...(typeof apiKey === 'string' && apiKey.trim() ? { apiKey } : {}),
            },
          }),
        ),
      )
      form.reset()
      client.setQueryData<AiOverview>(aiKeys.overview, (current) =>
        current ? { ...current, companyGateway: result } : current,
      )
      await client.invalidateQueries({ queryKey: aiKeys.overview })
      setSaved(true)
    } catch (error) {
      setError(error)
    } finally {
      setPending(false)
    }
  }

  return (
    <div aria-label="AI 接口">
      {gateway.editable ? (
        <form
          key={JSON.stringify([gateway.baseUrl, gateway.model, gateway.protocol, gateway.hasKey])}
          onSubmit={(event) => void save(event)}
          onChange={() => setSaved(false)}
        >
          <div className="settings-row">
            <label htmlFor="company-gateway-url">API 地址</label>
            <div className="settings-control">
              <input
                id="company-gateway-url"
                name="baseUrl"
                type="url"
                defaultValue={gateway.baseUrl}
                placeholder="https://gateway.example.com/v1"
                required
                maxLength={300}
                disabled={pending}
                spellCheck={false}
              />
            </div>
          </div>
          <div className="settings-row">
            <label htmlFor="company-gateway-model">模型 ID</label>
            <div className="settings-control">
              <input
                id="company-gateway-model"
                name="model"
                defaultValue={gateway.model}
                required
                maxLength={160}
                disabled={pending}
                spellCheck={false}
              />
            </div>
          </div>
          <div className="settings-row">
            <label htmlFor="company-gateway-protocol">接口协议</label>
            <div className="settings-control">
              <select
                id="company-gateway-protocol"
                name="protocol"
                defaultValue={gateway.protocol ?? 'auto'}
                disabled={pending}
              >
                <option value="auto">自动</option>
                <option value="responses">Responses</option>
                <option value="chat-completions">Chat Completions</option>
              </select>
            </div>
          </div>
          <div className="settings-row">
            <label htmlFor="company-gateway-key">API Key</label>
            <div className="settings-control">
              <div className="settings-inline">
                <input
                  id="company-gateway-key"
                  name="apiKey"
                  type="password"
                  autoComplete="new-password"
                  maxLength={2048}
                  disabled={pending}
                  aria-describedby="company-gateway-key-hint"
                />
                <button type="submit" className="primary" disabled={pending}>
                  {pending ? '正在保存…' : '保存网关配置'}
                </button>
              </div>
              <p className="hint" id="company-gateway-key-hint">
                首次使用某个 API 域名时填写对应的 Key，切回已保存的域名时可留空。
              </p>
            </div>
          </div>
          <ErrorMessage error={error} />
          {saved && (
            <p className="hint" role="status">
              {gateway.hasKey
                ? '已保存，下次模型调用生效。'
                : '已保存，请填写此 API 地址对应的 Key。'}
            </p>
          )}
        </form>
      ) : (
        <p className="hint">可在本机工作台修改 AI 接口配置。</p>
      )}
    </div>
  )
}
