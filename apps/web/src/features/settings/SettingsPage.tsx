import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { BudgetLimit } from './BudgetLimit.tsx'
import { CompanyGatewaySettings } from './CompanyGatewaySettings.tsx'
import { useAiOverview } from './queries.ts'
import './settings.css'

export function SettingsPage() {
  const overview = useAiOverview()
  const data = overview.data
  return (
    <main className="page settings-page">
      <header className="page-header">
        <h1>设置</h1>
      </header>
      <ErrorMessage error={overview.error} />
      {!data && !overview.error && <p className="notice">正在加载…</p>}
      {data && (
        <>
          <section className="wb-card settings-section" aria-label="AI 模型">
            <h2>AI 模型</h2>
            {data.companyGateway && <CompanyGatewaySettings gateway={data.companyGateway} />}
            {data.companyGateway?.editable && <BudgetLimit limitCny={data.budget.limitCny} />}
            {!data.companyGateway && <p className="hint">公司网关由工作台管理员管理。</p>}
          </section>
          <section className="wb-card settings-section" aria-label="今日额度">
            <h2>今日额度</h2>
            <p>
              {data.budget.day}（北京时间）｜已计费 {data.budget.spentCny.toFixed(2)} 元，工作台额度{' '}
              {data.budget.limitCny} 元
            </p>
            <p className="hint">公司网关的账单和实际用量以公司网关为准。</p>
          </section>
        </>
      )}
    </main>
  )
}
