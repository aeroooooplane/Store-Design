import type { AiModel, AiPurpose, AiSettings } from '@store/shared'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { BudgetLimit } from './BudgetLimit.tsx'
import { CompanyGatewaySettings } from './CompanyGatewaySettings.tsx'
import { useAiOverview, useUpdateAiSettings } from './queries.ts'

const NONE = ''

function price(model: AiModel): string {
  if (!model.price) return model.provider === 'local' ? '不收费' : '费用以公司网关为准'
  return `输入 ${model.price.inputCny} 元 / 输出 ${model.price.outputCny} 元（每百万 token）`
}

/** Asked before plans may leave this machine. */
export const CLOUD_CONFIRM =
  '开启后，识别失败或选用外部模型时，上传的图纸会发送到外部模型服务（如通义千问）识别，图纸内容会离开本机。确定开启吗？'

interface ChoiceProps {
  id: Exclude<keyof AiSettings, 'recognitionCloud'>
  label: string
  hint: string
  models: AiModel[]
  value: string | null
  /** Shown when nothing fits (no key configured). */
  empty: string
  allowNone?: boolean
  disabled: boolean
  onChange: (value: string | null) => void
}

function Choice({
  id,
  label,
  hint,
  models,
  value,
  empty,
  allowNone,
  disabled,
  onChange,
}: ChoiceProps) {
  const chosen = models.find((m) => m.id === value)
  return (
    <div className="settings-row">
      <label htmlFor={id}>{label}</label>
      <div className="settings-control">
        {models.length === 0 && !allowNone ? (
          <p className="hint">{empty}</p>
        ) : (
          <select
            id={id}
            value={value ?? NONE}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value === NONE ? null : e.target.value)}
          >
            {allowNone && <option value={NONE}>不使用</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        )}
        <p className="hint">
          {hint}
          {chosen ? ` 当前：${price(chosen)}。` : ''}
        </p>
      </div>
    </div>
  )
}

const can = (purpose: AiPurpose) => (m: AiModel) => m.purposes.includes(purpose)

/**
 * Site-wide AI settings (per-user settings come with accounts): which model acts as the agent,
 * which reads uploaded plans, which takes over when local recognition fails; and today's budget.
 */
export function SettingsPage() {
  const overview = useAiOverview()
  const update = useUpdateAiSettings()
  const data = overview.data
  const models = data?.models ?? []
  const settings = data?.settings
  const budget = data?.budget
  const busy = update.isPending

  return (
    <main className="page settings-page">
      <header className="page-header">
        <h1>设置</h1>
        <p>配置由当前工作台统一使用</p>
      </header>
      <ErrorMessage error={overview.error ?? update.error} />
      {!data && !overview.error && <p className="notice">正在加载…</p>}
      {data && settings && budget && (
        <>
          <section className="wb-card settings-section" aria-label="AI 模型">
            <h2>AI 模型</h2>
            <p className="hint">
              这里选择设计助理和平面识别使用的模型。模型配置好后会出现在列表中。
            </p>
            {data.companyGateway && <CompanyGatewaySettings gateway={data.companyGateway} />}
            {data.companyGateway?.editable && <BudgetLimit limitCny={budget.limitCny} />}
            <Choice
              id="agentModel"
              label="Agent"
              hint="用于工作台的设计助理。"
              models={models.filter(can('agent'))}
              value={settings.agentModel}
              empty={
                data.companyGateway?.editable
                  ? data.companyGateway.hasKey && !data.companyGateway.hasRuleIndex
                    ? '网关已保存，接入规则资料后即可选用。'
                    : '请先在上方填写公司网关配置。'
                  : '还没有可用的模型：请在服务器配置 DeepSeek 或通义千问的密钥。'
              }
              disabled={busy}
              onChange={(v) => v && update.mutate({ agentModel: v })}
            />
            <div className="settings-row">
              <label htmlFor="recognitionCloud">云端识别</label>
              <div className="settings-control">
                <label className="hint">
                  <input
                    id="recognitionCloud"
                    type="checkbox"
                    checked={settings.recognitionCloud}
                    disabled={busy}
                    onChange={(e) => {
                      const on = e.target.checked
                      if (on && !window.confirm(CLOUD_CONFIRM)) return
                      update.mutate({ recognitionCloud: on })
                    }}
                  />{' '}
                  允许把图纸发到外部模型识别
                </label>
                <p className={settings.recognitionCloud ? 'error' : 'hint'}>
                  {settings.recognitionCloud
                    ? '已开启：识别失败或选用外部模型时，图纸会发到外部。'
                    : '默认关闭：图纸只在本机识别，不会发到外部。下面两项在开启后才生效。'}
                </p>
              </div>
            </div>
            <Choice
              id="recognitionModel"
              label="平面识别"
              hint={
                settings.recognitionCloud
                  ? '上传简图时先用它识别。本地识别不收费。'
                  : '云端识别关闭时一律用本地识别（不收费）。'
              }
              models={models.filter(can('recognition'))}
              value={settings.recognitionModel}
              empty="本地识别不可用。"
              disabled={busy || !settings.recognitionCloud}
              onChange={(v) => v && update.mutate({ recognitionModel: v })}
            />
            <Choice
              id="recognitionFallback"
              label="识别失败后"
              hint="比例无法标定、边界不闭合或置信度低于 0.6 时改用它（需要能看图的联网模型）。"
              models={models.filter(
                (m) =>
                  m.id !== 'local' &&
                  m.vision &&
                  can('recognition')(m) &&
                  m.id !== settings.recognitionModel,
              )}
              value={settings.recognitionFallback}
              empty=""
              allowNone
              disabled={busy || !settings.recognitionCloud}
              onChange={(v) => update.mutate({ recognitionFallback: v })}
            />
            {update.isSuccess && (
              <p className="hint" role="status">
                已保存。
              </p>
            )}
          </section>

          <section className="wb-card settings-section" aria-label="今日额度">
            <h2>今日额度</h2>
            <p>
              {budget.day}（北京时间）：已用 {budget.spentCny.toFixed(2)} 元，剩余{' '}
              <strong>{budget.remainingCny.toFixed(2)}</strong> 元，共 {budget.limitCny} 元
              {budget.exceeded
                ? '。额度已用完，AI 功能暂停到明天 0 点；本地识别与自动排布照常可用。'
                : '。'}
            </p>
            <p className="hint">
              设计助理和平面识别共用额度。已有单价的模型按使用量估算，公司网关的实际费用和限额以网关为准。
            </p>
          </section>
        </>
      )}
    </main>
  )
}
