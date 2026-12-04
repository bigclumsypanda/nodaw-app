import { Bot } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AGENT_LIBRARY_SCOPE_ID } from "@/Application/AgentLibrary/Config/AgentLibraryConfig";
import type { ProjectMcpService } from "@/Application/Mcp/Interfaces/ProjectMcpService";
import type { AgentSkillsService } from "@/Application/Projects/Interfaces/AgentSkillsService";
import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";

import { useProjectStatusNotices } from "../../Hooks/Projects/useProjectStatusNotices";
import { ProjectMcpSection } from "./ProjectMcpSection";
import { ProjectSkillsSection } from "./ProjectSkillsSection";
import { ProjectStatusMessages } from "./ProjectStatusMessages";

export interface AgentLibraryPageProps
{
  readonly skills: AgentSkillsService;
  readonly mcp: ProjectMcpService;
}

export function AgentLibraryPage({ skills, mcp }: AgentLibraryPageProps)
{
  const { t } = useTranslation("home");
  const status = useProjectStatusNotices();

  return (
    <WorkspacePage
      layout="sections"
      description={t("shell.pages.library.description")}
      icon={Bot}
      title={t("shell.pages.library.title")}
      footer={<ProjectStatusMessages status={status} />}
      testId="agent-library-page"
    >
      <ProjectSkillsSection projectId={AGENT_LIBRARY_SCOPE_ID} scope="library" service={skills} onNotice={status.showNotice} onError={status.showError} />
      <ProjectMcpSection projectId={AGENT_LIBRARY_SCOPE_ID} scope="library" service={mcp} onNotice={status.showNotice} onError={status.showError} />
    </WorkspacePage>
  );
}
