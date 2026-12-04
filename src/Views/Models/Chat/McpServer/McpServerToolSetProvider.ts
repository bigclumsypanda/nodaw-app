import { SoundShelves } from "@/Application/Agents/Models/SoundShelves";
import { StudioGuide } from "@/Application/Agents/Models/StudioGuide";
import { StudioReadinessGate } from "@/Application/Agents/Models/StudioReadinessGate";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ChatScopeKey } from "@/Application/Chat/Messages/ChatScopeKey";
import { MCP_SERVER_CHAT_ID } from "@/Application/McpServer/Config/McpServerConfig";
import { MCP_NO_PROJECT } from "@/Application/McpServer/Config/McpServerInstructions";
import type { McpServerToolSet } from "@/Application/McpServer/Interfaces/McpServerToolSet";
import { McpProjectContextTool } from "@/Application/McpServer/Models/McpProjectContextTool";
import { McpProjectFileLine } from "@/Application/McpServer/Models/McpProjectFileLine";
import { ProjectSaveClock } from "@/Application/Projects/ProjectFiles/Models/ProjectSaveClock";

import type { McpServerToolSetProviderDependencies } from "../Interfaces/McpServerToolSetProviderDependencies";
import { PiPromptBuilder } from "../Runtime/PiPromptBuilder";
import { TurnContextBuilder } from "../Runtime/TurnContextBuilder";

export class McpServerToolSetProvider
{
  private readonly dependencies: McpServerToolSetProviderDependencies;
  private readonly saves: ProjectSaveClock;

  constructor(dependencies: McpServerToolSetProviderDependencies)
  {
    this.dependencies = dependencies;
    this.saves = new ProjectSaveClock(dependencies.projectFiles);
  }

  async resolve(): Promise<McpServerToolSet>
  {
    const project = this.dependencies.getProject();
    const resources = project === null ? null : await this.dependencies.getProjectAgentResources?.(project.id) ?? null;

    const describe = async (remote: boolean): Promise<string> => {
      const takes = project === null ? undefined : await this.dependencies.workspaceFiles?.takeSummaries(project.files);

      const context = TurnContextBuilder.project({
        project,
        activeSongId: this.dependencies.projectFiles.currentSong()?.id ?? null,
        revision: this.dependencies.projectFiles.currentSong() === null ? null : this.dependencies.projectFiles.scores.revision,
        studio: SoundShelves.studio(this.dependencies, project),
        readiness: StudioReadinessGate.note(this.dependencies.studio, this.dependencies.projectFiles),
        ...(takes === undefined ? {} : { takes }),
      });

      const opening = project === null ? [MCP_NO_PROJECT] : [];
      const file = McpProjectFileLine.describe(this.dependencies.projectFiles, this.saves);

      return [context, ...(file === null ? [] : [file]), ...opening, ...await PiPromptBuilder.projectSections(resources), await StudioGuide.text(this.dependencies, remote)].join("\n\n");
    };

    return {
      tools: [
        McpProjectContextTool.bind(describe),
        ...AgentToolSetFactory.createForMcp({
          projectFiles: this.dependencies.projectFiles,
          analysis: this.dependencies.analysis,
          content: this.dependencies.content,
          contentOffers: this.dependencies.contentOffers,
          stems: this.dependencies.stems,
          preparedTracks: this.dependencies.preparedTracks,
          studio: this.dependencies.studio,
          soundGeneration: this.dependencies.soundGeneration,
          soundEffects: this.dependencies.soundEffects,
          plugins: this.dependencies.plugins,
          gear: this.dependencies.gear,
          assistantFiles: this.dependencies.assistantFiles,
          workspaceFiles: this.dependencies.workspaceFiles,
          fileStore: this.dependencies.fileStore,
          takeClips: this.dependencies.takeClips,
          trackLoad: this.dependencies.trackLoad,
          songTags: this.dependencies.songTags,
          instructions: this.dependencies.instructions,
          resources,
          projectFileActions: this.dependencies.projectFileActions,
        }),
      ],
      contextKey: ChatScopeKey.forScope({ projectId: project?.id ?? "no-project" }, MCP_SERVER_CHAT_ID),
      isCurrent: () => this.dependencies.getProject()?.id === project?.id,
      scoreRevision: () => this.dependencies.projectFiles.current() === null ? null : this.dependencies.projectFiles.scores.revision,
    };
  }
}
