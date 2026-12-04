import type { AssistantStudioPort } from "@/Application/Ports/Interfaces/AssistantStudioPort";
import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { SongsExportOptions } from "@/Application/Songs/Interfaces/SongsExportOptions";
import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";

import type { AssistantActivityLog } from "../Models/AssistantActivityLog";
import type { AssistantContent } from "./AssistantContent";

export interface AssistantFileServices
{
  readonly studio: AssistantStudioPort;
  readonly enabled: () => Promise<boolean>;
  readonly activity: AssistantActivityLog;
  readonly content: AssistantContent;
  readonly exportSongs: (
    options: SongsExportOptions & { readonly folder: string },
    run?: { readonly signal?: AbortSignal; readonly onStep?: (step: SongsExportStep) => void },
  ) => Promise<ExportSongsResult | null>;
}
