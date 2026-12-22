import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiHref } from '../../api/deployment.ts'
import {
  AssetListSchema,
  DeliveryListSchema,
  DeliverySchema,
  DraftSavedSchema,
  DraftSchema,
  LayoutCandidatesSchema,
  NodeCameraListSchema,
  NodeCameraSchema,
  BackgroundImageSchema,
  NodeCreatedSchema,
  NodeEditHistorySchema,
  NodeRenderListSchema,
  NodeSchema,
  NodeTreeSchema,
  RenderImageSchema,
} from '@store/shared'
import type {
  CameraCreate,
  CameraUpdate,
  RenderBackground,
  DeliveryCreate,
  Draft,
  DraftSaved,
  DraftPut,
  LayoutGenerate,
  NodeCreateInput,
  NodeRenderList,
  NodeSpaceUpdate,
  RenderImage,
  RenderedMode,
} from '@store/shared'
import { api, ifMatch, unwrap } from '../../api/client.ts'
import { displayKeys } from '../display/queries.ts'

/** Every response is parsed with the shared schemas, so runtime data matches the types. */
export const workbenchKeys = {
  tree: (projectId: string) => ['workbench', projectId, 'tree'] as const,
  node: (nodeId: string) => ['workbench', 'node', nodeId] as const,
  history: (nodeId: string) => ['workbench', 'node-history', nodeId] as const,
  drafts: (projectId: string) => ['workbench', projectId, 'drafts'] as const,
  assets: ['workbench', 'assets'] as const,
  cameras: (nodeId: string) => ['workbench', 'cameras', nodeId] as const,
  cameraActions: (nodeId: string) => ['workbench', 'camera-actions', nodeId] as const,
  renders: (nodeId: string) => ['workbench', 'renders', nodeId] as const,
  deliveries: (nodeId: string) => ['workbench', 'deliveries', nodeId] as const,
}

export function useTree(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.tree(projectId),
    queryFn: async () =>
      NodeTreeSchema.parse(
        unwrap(
          await api.GET('/api/v1/projects/{projectId}/nodes', {
            params: { path: { projectId }, query: { includeHidden: 'true' } },
          }),
        ),
      ),
  })
}

/** A node’s saved layout and effective space, including any edit made on that node. */
export const nodeQuery = (nodeId: string) => ({
  queryKey: workbenchKeys.node(nodeId),
  staleTime: 30_000,
  queryFn: async () =>
    NodeSchema.parse(
      unwrap(await api.GET('/api/v1/nodes/{nodeId}', { params: { path: { nodeId } } })),
    ),
})

export function useNode(nodeId: string | null) {
  return useQuery({ ...nodeQuery(nodeId ?? 'none'), enabled: nodeId !== null })
}

/** The whole catalogue: placeable models plus those that can only be placeholders. */
export function useCatalog() {
  return useQuery({
    queryKey: workbenchKeys.assets,
    staleTime: 5 * 60_000,
    queryFn: async () => AssetListSchema.parse(unwrap(await api.GET('/api/v1/assets'))).items,
  })
}

export function useDrafts(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.drafts(projectId),
    queryFn: async (): Promise<Draft[]> =>
      unwrap(
        await api.GET('/api/v1/projects/{projectId}/drafts', {
          params: { path: { projectId } },
        }),
      ).drafts.map((draft) => DraftSchema.parse(draft)),
  })
}

export async function putDraft(
  projectId: string,
  body: DraftPut,
  revision: number | null,
): Promise<DraftSaved> {
  const header = revision === null ? {} : ifMatch(revision)
  return DraftSavedSchema.parse(
    unwrap(
      await api.PUT('/api/v1/projects/{projectId}/draft', {
        params: { path: { projectId }, header },
        body,
      }),
    ),
  )
}

export function useNodeEditHistory(nodeId: string, enabled: boolean) {
  return useQuery({
    queryKey: workbenchKeys.history(nodeId),
    enabled,
    queryFn: async () =>
      NodeEditHistorySchema.parse(
        unwrap(await api.GET('/api/v1/nodes/{nodeId}/history', { params: { path: { nodeId } } })),
      ).entries,
  })
}

export function useRestoreNodeEdit(projectId: string, nodeId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({
      editId,
      expectedLatestId,
    }: {
      editId: string
      expectedLatestId: string
    }) =>
      NodeSchema.parse(
        unwrap(
          await api.POST('/api/v1/nodes/{nodeId}/history/{editId}/restore', {
            params: { path: { nodeId, editId } },
            body: { expectedLatestId },
          }),
        ),
      ),
    onSuccess: async (node) => {
      await client.cancelQueries({ queryKey: workbenchKeys.node(nodeId) })
      client.setQueryData(workbenchKeys.node(nodeId), node)
      await Promise.all([
        client.invalidateQueries({ queryKey: workbenchKeys.tree(projectId) }),
        client.invalidateQueries({ queryKey: workbenchKeys.drafts(projectId) }),
        client.invalidateQueries({ queryKey: workbenchKeys.cameras(nodeId) }),
        client.invalidateQueries({ queryKey: workbenchKeys.renders(nodeId) }),
        client.invalidateQueries({ queryKey: workbenchKeys.deliveries(nodeId) }),
        client.invalidateQueries({ queryKey: workbenchKeys.history(nodeId) }),
        client.invalidateQueries({ queryKey: displayKeys.node(nodeId) }),
      ])
    },
  })
}

export function useCreateNode(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (body: NodeCreateInput) =>
      NodeCreatedSchema.parse(
        unwrap(
          await api.POST('/api/v1/projects/{projectId}/nodes', {
            params: { path: { projectId } },
            body,
          }),
        ),
      ),
    // Awaited, so callers can select the new node once the tree contains it.
    onSuccess: (created) => {
      client.setQueryData(workbenchKeys.node(created.node.id), created.node)
      return client.invalidateQueries({ queryKey: workbenchKeys.tree(projectId) })
    },
  })
}

export function useUpdateNodeSpace(projectId: string, nodeId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (body: NodeSpaceUpdate) =>
      NodeCreatedSchema.parse(
        unwrap(
          await api.PATCH('/api/v1/nodes/{nodeId}/space', {
            params: { path: { nodeId } },
            body,
          }),
        ),
      ),
    onSuccess: async ({ node }) => {
      client.setQueryData(workbenchKeys.node(nodeId), node)
      await Promise.all([
        client.invalidateQueries({ queryKey: workbenchKeys.drafts(projectId) }),
        client.invalidateQueries({ queryKey: workbenchKeys.cameras(nodeId) }),
        client.invalidateQueries({ queryKey: workbenchKeys.renders(nodeId) }),
        client.invalidateQueries({ queryKey: displayKeys.node(nodeId) }),
      ])
    },
  })
}

export function useNodeVisibility(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ nodeId, hidden }: { nodeId: string; hidden: boolean }) => {
      const params = { params: { path: { nodeId } } }
      return NodeSchema.parse(
        unwrap(
          hidden
            ? await api.POST('/api/v1/nodes/{nodeId}/hide', params)
            : await api.POST('/api/v1/nodes/{nodeId}/restore', params),
        ),
      )
    },
    onSettled: () => client.invalidateQueries({ queryKey: workbenchKeys.tree(projectId) }),
  })
}

export function useRenameNode(projectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ nodeId, name }: { nodeId: string; name: string }) =>
      NodeSchema.parse(
        unwrap(
          await api.PATCH('/api/v1/nodes/{nodeId}', {
            params: { path: { nodeId } },
            body: { name },
          }),
        ),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: workbenchKeys.tree(projectId) }),
  })
}

export function useGenerateLayouts() {
  return useMutation({
    mutationFn: async (
      body: Partial<LayoutGenerate> & Pick<LayoutGenerate, 'space' | 'shopType'>,
    ) => LayoutCandidatesSchema.parse(unwrap(await api.POST('/api/v1/layouts/generate', { body }))),
  })
}

/** All views of a white-model node, including removed ones (they can be restored). */
export function useCameras(nodeId: string, enabled = true) {
  return useQuery({
    queryKey: workbenchKeys.cameras(nodeId),
    enabled,
    queryFn: async () =>
      NodeCameraListSchema.parse(
        unwrap(
          await api.GET('/api/v1/nodes/{nodeId}/cameras', {
            params: { path: { nodeId }, query: { includeDeleted: 'true' } },
          }),
        ),
      ).cameras,
  })
}

export function useInitializeCameras(nodeId: string, regenerate = false) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: workbenchKeys.cameraActions(nodeId),
    mutationFn: async () =>
      NodeCameraListSchema.parse(
        unwrap(
          await api.POST('/api/v1/nodes/{nodeId}/cameras/initialize', {
            params: { path: { nodeId }, query: regenerate ? { regenerate: 'true' } : {} },
          }),
        ),
      ).cameras,
    onSuccess: async (cameras) => {
      const queryKey = workbenchKeys.cameras(nodeId)
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, cameras)
      if (regenerate) {
        await client.invalidateQueries({ queryKey: workbenchKeys.renders(nodeId) })
        await client.invalidateQueries({ queryKey: displayKeys.node(nodeId) })
      }
    },
  })
}

export type CameraAction =
  | { type: 'add'; camera: CameraCreate }
  | { type: 'update'; cameraId: string; patch: CameraUpdate }
  | { type: 'remove' | 'restore'; cameraId: string }

export function useCameraAction(nodeId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: workbenchKeys.cameraActions(nodeId),
    mutationFn: async (action: CameraAction) => {
      if (action.type === 'add') {
        return unwrap(
          await api.POST('/api/v1/nodes/{nodeId}/cameras', {
            params: { path: { nodeId } },
            body: action.camera,
          }),
        )
      }
      const params = { params: { path: { cameraId: action.cameraId } } }
      return NodeCameraSchema.parse(
        unwrap(
          action.type === 'update'
            ? await api.PATCH('/api/v1/cameras/{cameraId}', { ...params, body: action.patch })
            : action.type === 'remove'
              ? await api.DELETE('/api/v1/cameras/{cameraId}', params)
              : await api.POST('/api/v1/cameras/{cameraId}/restore', params),
        ),
      )
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: workbenchKeys.cameras(nodeId) })
      // A re-aimed view makes its images stale.
      await client.invalidateQueries({ queryKey: workbenchKeys.renders(nodeId) })
      await client.invalidateQueries({ queryKey: displayKeys.node(nodeId) })
    },
  })
}

/** The newest image of every view and mode of a render node. */
export function useRenders(nodeId: string) {
  return useQuery({
    queryKey: workbenchKeys.renders(nodeId),
    queryFn: async () =>
      NodeRenderListSchema.parse(
        unwrap(await api.GET('/api/v1/nodes/{nodeId}/renders', { params: { path: { nodeId } } })),
      ),
  })
}

/** Uploads one rendered view (PNG bytes) and returns the stored image. */
export async function uploadRender(
  nodeId: string,
  cameraId: string,
  mode: RenderedMode,
  png: Blob,
  backgroundRevision?: number,
): Promise<RenderImage> {
  return RenderImageSchema.parse(
    unwrap(
      await api.PUT('/api/v1/nodes/{nodeId}/renders/{cameraId}/{mode}', {
        params: { path: { nodeId, cameraId, mode }, query: { backgroundRevision } },
        body: png,
        bodySerializer: (body) => body as Blob,
        headers: { 'content-type': 'image/png' },
      }),
    ),
  )
}

export async function uploadBackgroundImage(cameraId: string, file: File) {
  return BackgroundImageSchema.parse(
    unwrap(
      await api.POST('/api/v1/cameras/{cameraId}/background-image', {
        params: { path: { cameraId } },
        body: file,
        bodySerializer: (body) => body as Blob,
        headers: { 'content-type': file.type },
      }),
    ),
  )
}

export async function saveCameraBackground(
  cameraId: string,
  background: RenderBackground | null,
  expectedBackgroundRevision: number,
) {
  return NodeCameraSchema.parse(
    unwrap(
      await api.PATCH('/api/v1/cameras/{cameraId}', {
        params: { path: { cameraId } },
        body: { background, expectedBackgroundRevision },
      }),
    ),
  )
}

/** The list with a just-uploaded image in place of the older one of its view and mode. */
export function withImage(
  list: NodeRenderList | undefined,
  nodeId: string,
  image: RenderImage,
): NodeRenderList {
  const others = (list?.images ?? []).filter(
    (i) => !(i.cameraId === image.cameraId && i.mode === image.mode),
  )
  return { nodeId, images: [...others, image] }
}

/** ZIP of the current images, served by the API as a download. */
export const renderArchiveUrl = (nodeId: string) =>
  apiHref(`/api/v1/nodes/${nodeId}/renders/archive`)

/** Earlier deliveries of a render node, newest first. */
export function useDeliveries(nodeId: string) {
  return useQuery({
    queryKey: workbenchKeys.deliveries(nodeId),
    queryFn: async () =>
      DeliveryListSchema.parse(
        unwrap(
          await api.GET('/api/v1/nodes/{nodeId}/deliveries', { params: { path: { nodeId } } }),
        ),
      ).deliveries,
  })
}

/** Builds both PDFs and the ZIP on the server (the plan image comes from the browser). */
export function useCreateDelivery(nodeId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: DeliveryCreate) =>
      DeliverySchema.parse(
        unwrap(
          await api.POST('/api/v1/nodes/{nodeId}/deliveries', {
            params: { path: { nodeId } },
            body: input,
          }),
        ),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: workbenchKeys.deliveries(nodeId) }),
  })
}
