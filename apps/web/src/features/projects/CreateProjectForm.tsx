import { ProjectForm } from './ProjectForm.tsx'
import { useCreateProject } from './queries.ts'

const initial = { name: '', shopType: 'side_hall', market: 'domestic', siStyle: 'SI1.0' } as const

export function CreateProjectForm({
  onCreated,
  onBusyChange,
}: { onCreated?: () => void; onBusyChange?: (busy: boolean) => void } = {}) {
  const create = useCreateProject()

  return (
    <ProjectForm
      initial={initial}
      label="新建项目"
      saving={create.isPending}
      error={create.error}
      onSave={async (input) => {
        onBusyChange?.(true)
        try {
          await create.mutateAsync(input)
          onCreated?.()
        } finally {
          onBusyChange?.(false)
        }
      }}
      clearNameOnSave
      requireStoreType
    />
  )
}
