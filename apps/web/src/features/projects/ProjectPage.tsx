import { useParams } from 'react-router'
import { ErrorMessage } from '../../components/ErrorMessage.tsx'
import { isProjectPilot } from '../../api/deployment.ts'
import { ProjectPilot } from './ProjectPilot.tsx'
import { Workbench } from '../workbench/Workbench.tsx'
import { useProject } from './queries.ts'

/** A project: the workbench, with name, details and SI switch in its project card. */
export function ProjectPage() {
  const { projectId = '' } = useParams()
  const project = useProject(projectId)

  return (
    <main className={isProjectPilot ? 'page page-projects' : 'page page-workbench'}>
      <ErrorMessage error={project.error} />
      {project.data?.deletedAt ? (
        <p className="notice">项目在回收站中，恢复后才能继续编辑。</p>
      ) : project.data ? (
        isProjectPilot ? (
          <ProjectPilot key={projectId} project={project.data} />
        ) : (
          <Workbench project={project.data} />
        )
      ) : null}
    </main>
  )
}
