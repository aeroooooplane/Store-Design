import { useQuery } from '@tanstack/react-query'
import { AiOverviewSchema } from '@store/shared'
import { api, unwrap } from '../../api/client.ts'

export const aiKeys = {
  overview: ['ai', 'overview'] as const,
  budget: ['ai', 'budget'] as const,
}

/** Usable models, the choices in force and today's budget, in one request. */
export function useAiOverview() {
  return useQuery({
    queryKey: aiKeys.overview,
    queryFn: async () => AiOverviewSchema.parse(unwrap(await api.GET('/api/v1/ai'))),
  })
}
