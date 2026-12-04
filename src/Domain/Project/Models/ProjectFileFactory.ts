import { DEFAULT_AGENT_INTERACTIONS } from "../Config/AgentInteractionsConfig";
import { EMPTY_PROJECT_METADATA } from "../Config/EmptyMetadataConfig";
import type { NewProjectFileInput } from "../Interfaces/NewProjectFileInput";
import type { ProjectFile } from "../Interfaces/ProjectFile";
import { ProjectIdFactory } from "./ProjectIdFactory";
import { ProjectSongEdits } from "./ProjectSongEdits";

export class ProjectFileFactory
{
  static create(input: NewProjectFileInput = {}): ProjectFile
  {
    const now = (input.now ?? (() => new Date().toISOString()))();

    const empty: ProjectFile = {
      id: ProjectIdFactory.create(),
      name: input.name?.trim() || "Untitled project",
      createdAt: now,
      updatedAt: now,
      songs: [],
      engine: null,
      dependencies: [],
      pinned: [],
      pluginSounds: [],
      plugins: [],
      portable: "full",
      agentConfiguration: {
        instructions: { markdown: "", enabled: true, updatedAt: null },
        skillsEnabled: true,
        skillChoices: [],
        mcpChoices: [],
        interactions: DEFAULT_AGENT_INTERACTIONS,
      },
      files: [],
      metadata: EMPTY_PROJECT_METADATA,
    };

    return ProjectSongEdits.create(empty, { now }).project;
  }
}
