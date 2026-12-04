import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";

import type { AssistantFileAccess } from "../Models/AssistantFileAccess";

export type PluginsToolContext = {
  readonly access: AssistantFileAccess;
  readonly services: AssistantFileServices;
  readonly plugins: Required<Pick<PluginToolServices, "manager" | "installer">> & PluginToolServices;
};
