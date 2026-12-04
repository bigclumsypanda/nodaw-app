import { Bot } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ProjectMcpService } from "@/Application/Mcp/Interfaces/ProjectMcpService";
import type { RemoteMcpSnapshot } from "@/Application/Mcp/Interfaces/RemoteMcpSnapshot";
import type { ProjectAgentResourcesService } from "@/Application/Projects/Interfaces/ProjectAgentResourcesService";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";

import { useProjectStatusNotices } from "../../Hooks/Projects/useProjectStatusNotices";
import { ProjectDiagnosticsSection } from "./ProjectDiagnosticsSection";
import { ProjectInstructionsSection } from "./ProjectInstructionsSection";
import { ProjectInteractionsSection } from "./ProjectInteractionsSection";
import { ProjectMcpSection } from "./ProjectMcpSection";
import { ProjectSkillsSection } from "./ProjectSkillsSection";
import { ProjectStatusMessages } from "./ProjectStatusMessages";

export interface ProjectAgentPageProps
{
  readonly project: Pick<ProjectFile, "id" | "agentConfiguration">;
  readonly resourcesService: ProjectAgentResourcesService;
  readonly mcpService: ProjectMcpService;
  readonly mcpRuntime?: RemoteMcpSnapshot;
}

export function ProjectAgentPage({ project, resourcesService, mcpService, mcpRuntime }: ProjectAgentPageProps)
{
  const projectId = project.id;
  const { t } = useTranslation("home");
  const status = useProjectStatusNotices();

  return (
    <WorkspacePage
      layout="sections"
      description={t("shell.pages.agent.description")}
      icon={Bot}
      title={t("shell.pages.agent.title")}
      footer={<ProjectStatusMessages status={status} />}
      testId="project-agent-panel"
    >
      <ProjectInstructionsSection projectId={projectId} stored={project.agentConfiguration.instructions} service={resourcesService} onNotice={status.showNotice} onError={status.showError} />
      <ProjectInteractionsSection interactions={project.agentConfiguration.interactions} projectId={projectId} service={resourcesService} onError={status.showError} />
      <ProjectSkillsSection projectId={projectId} scope="project" service={resourcesService} onNotice={status.showNotice} onError={status.showError} />
      <ProjectMcpSection projectId={projectId} scope="project" service={mcpService} runtime={mcpRuntime} onNotice={status.showNotice} onError={status.showError} />
      <ProjectDiagnosticsSection projectId={projectId} service={resourcesService} />
    </WorkspacePage>
  );
}
