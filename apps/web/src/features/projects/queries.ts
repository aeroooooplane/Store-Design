import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Project, ProjectCreate, ProjectList, ProjectUpdate } from '@store/shared'
import { api, ifMatch, unwrap } from '../../api/client.ts'
import { apiHref } from '../../api/deployment.ts'

export interface ProjectListParams {
  q: string
  status: 'active' | 'deleted' | 'history'
  page: number
}

export const PAGE_SIZE = 20

const keys = {
  all: ['projects'] as const,
  list: (params: ProjectListParams) => ['projects', 'list', params] as const,
  detail: (id: string) => ['projects', 'detail', id] as const,
}

export function useProjectList(params: ProjectListParams) {
  return useQuery({
    queryKey: keys.list(params),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/projects', {
          params: {
            query: {
              status: params.status,
              page: params.page,
              pageSize: PAGE_SIZE,
              ...(params.q.trim() ? { q: params.q.trim() } : {}),
            },
          },
        }),
      ),
    placeholderData: (previous, query) =>
      query?.queryKey[2]?.status === params.status ? keepPreviousData(previous) : undefined,
  })
}

export function useProject(id: string) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/projects/{projectId}', { params: { path: { projectId: id } } }),
      ),
  })
}

export function useCreateProject() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (body: ProjectCreate) => unwrap(await api.POST('/api/v1/projects', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.all }),
  })
}

/** Changes project settings (e.g. SI style), guarded by the revision the page loaded. */
export function useUpdateProject() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ project, patch }: { project: Project; patch: ProjectUpdate }) =>
      unwrap(
        await api.PATCH('/api/v1/projects/{projectId}', {
          params: { path: { projectId: project.id }, header: ifMatch(project.revision) },
          body: patch,
        }),
      ),
    onSuccess: (updated) => {
      client.setQueryData(keys.detail(updated.id), updated)
      client.setQueriesData<ProjectList>({ queryKey: ['projects', 'list'] }, (list) =>
        list
          ? { ...list, items: list.items.map((item) => (item.id === updated.id ? updated : item)) }
          : list,
      )
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.all }),
  })
}

/** Moves a project into the recycle bin or back, guarded by its current revision. */
export function useSetProjectDeleted() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ project, deleted }: { project: Project; deleted: boolean }) => {
      const params = { path: { projectId: project.id }, header: ifMatch(project.revision) }
      return deleted
        ? unwrap(await api.DELETE('/api/v1/projects/{projectId}', { params }))
        : unwrap(await api.POST('/api/v1/projects/{projectId}/restore', { params }))
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.all }),
  })
}

/** The import API takes at most 5 MB of JSON. */
const MAX_IMPORT_BYTES = 5 * 1024 * 1024

/** Reads a project file (own export or a legacy backup) and imports it as a new project. */
export function useImportProject() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('文件超过 5 MB，无法导入')
      let data: unknown
      try {
        data = JSON.parse(await file.text())
      } catch {
        throw new Error('这不是有效的项目文件（不是 JSON）')
      }
      return unwrap(await api.POST('/api/v1/projects/import', { body: { data } }))
    },
    onSuccess: () => client.invalidateQueries({ queryKey: keys.all }),
  })
}

export const projectExportUrl = (projectId: string) =>
  apiHref(`/api/v1/projects/${projectId}/export`)

export function useCopyToHistory() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (project: Project) =>
      unwrap(
        await api.POST('/api/v1/projects/{projectId}/history-copy', {
          params: { path: { projectId: project.id }, header: ifMatch(project.revision) },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', 'list'] }),
  })
}
