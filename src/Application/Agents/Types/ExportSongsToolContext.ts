import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { AssistantFileAccess } from "../Models/AssistantFileAccess";

export type ExportSongsToolContext = { readonly access: AssistantFileAccess; readonly services: AssistantFileServices; readonly project: ProjectFile };
