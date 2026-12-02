import { ModelArtworkSchema } from '@store/shared'
import { api, unwrap } from '../../../api/client.ts'

export async function uploadArtwork(projectId: string, name: string, image: Blob) {
  return ModelArtworkSchema.parse(
    unwrap(
      await api.POST('/api/v1/projects/{projectId}/model-artwork', {
        params: { path: { projectId }, query: { name } },
        body: image,
        bodySerializer: (body) => body as Blob,
        headers: { 'content-type': image.type },
      }),
    ),
  )
}
