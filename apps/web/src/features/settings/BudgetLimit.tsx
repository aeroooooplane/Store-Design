import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AiBudgetSchema } from '@store/shared'
import type { AiOverview } from '@store/shared'
import { api, unwrap } from '../../api/client.ts'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { aiKeys } from './queries.ts'

export function BudgetLimit({ limitCny }: { limitCny: number }) {
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: async (value: number) =>
      AiBudgetSchema.parse(
        unwrap(await api.PATCH('/api/v1/ai/budget', { body: { limitCny: value } })),
      ),
    onSuccess: (budget) =>
      client.setQueryData<AiOverview>(aiKeys.overview, (current) =>
        current ? { ...current, budget } : current,
      ),
    onSettled: () => client.invalidateQueries({ queryKey: aiKeys.overview }),
  })

  return (
    <form
      className="settings-row"
      onSubmit={(event) => {
        event.preventDefault()
        const input = new FormData(event.currentTarget).get('limitCny')
        if (typeof input === 'string' && input.trim()) save.mutate(Number(input))
      }}
      onChange={() => save.reset()}
    >
      <label htmlFor="ai-daily-limit">每日额度（元）</label>
      <div className="settings-control">
        <div className="settings-inline">
          <input
            id="ai-daily-limit"
            key={limitCny}
            name="limitCny"
            type="number"
            required
            min={0}
            max={100000}
            step="0.01"
            defaultValue={limitCny}
            disabled={save.isPending}
          />
          <button type="submit" disabled={save.isPending}>
            {save.isPending ? '正在保存…' : '保存额度'}
          </button>
        </div>
        <p className="hint">按北京时间每日重置。设为 0 可暂停模型调用。</p>
        {save.isSuccess && (
          <span className="hint" role="status">
            额度已保存。
          </span>
        )}
        <ErrorMessage error={save.error} />
      </div>
    </form>
  )
}
