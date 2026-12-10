import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CompanyGatewaySchema } from '@store/shared'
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
    if (typeof baseUrl !== 'string' || typeof model !== 'string') return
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
    <section className="wb-card settings-section" aria-label="公司网关">
      <h2>公司网关</h2>
      <p className="hint">设计助理通过 Responses API 查询 SI 和建店规则。</p>
      <p className="hint">
        {gateway.hasKey ? 'API Key 已配置' : 'API Key 待配置'} ·{' '}
        {gateway.hasRuleIndex ? '规则资料已接入' : '规则索引待后端配置'}
      </p>
      {!gateway.baseUrl && <p className="hint">请先在后端登记公司的可信网关域名。</p>}
      {gateway.editable ? (
        <form
          key={JSON.stringify([gateway.baseUrl, gateway.model, gateway.hasKey])}
          onSubmit={(event) => void save(event)}
          onChange={() => setSaved(false)}
        >
          <div className="settings-row">
            <label htmlFor="company-gateway-url">网关地址</label>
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
            <label htmlFor="company-gateway-key">API Key</label>
            <div className="settings-control">
              <input
                id="company-gateway-key"
                name="apiKey"
                type="password"
                autoComplete="new-password"
                maxLength={2048}
                disabled={pending}
                aria-describedby="company-gateway-key-hint"
              />
              <p className="hint" id="company-gateway-key-hint">
                {gateway.hasKey
                  ? '留空保留现有 Key。输入新 Key 后保存即可更换。'
                  : '填写公司网关签发的 Key。'}
              </p>
            </div>
          </div>
          <ErrorMessage error={error} />
          <div className="settings-gateway-actions">
            <button type="submit" className="primary" disabled={pending}>
              {pending ? '正在保存…' : '保存网关配置'}
            </button>
            {saved && (
              <span role="status" className="hint">
                已保存。设计助理下次使用公司网关时生效。
              </span>
            )}
          </div>
        </form>
      ) : (
        <p className="hint">可在本机工作台修改网关配置。</p>
      )}
    </section>
  )
}
