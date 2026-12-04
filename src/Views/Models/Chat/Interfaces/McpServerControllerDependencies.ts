import type { McpServerHostPort } from "@/Application/Ports/Interfaces/McpServerHostPort";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import type { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

import type { McpServerToolSetProvider } from "../McpServer/McpServerToolSetProvider";

export interface McpServerControllerDependencies
{
  readonly host: McpServerHostPort;
  readonly preferences: PreferencesService;
  readonly toolSets: McpServerToolSetProvider;
  readonly editLock?: Pick<ProjectEditLock, "acquire">;
  readonly fileActionsEnabled?: () => Promise<boolean>;
  readonly projectFiles?: Pick<ProjectFileService, "current" | "subscribe">;
}
