import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { SongsExportOptions } from "@/Application/Songs/Interfaces/SongsExportOptions";
import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";

export interface SongsExportRun
{
  readonly running: boolean;
  readonly step: SongsExportStep | null;
  readonly result: ExportSongsResult | null;
  readonly error: string | null;
  readonly start: (options: SongsExportOptions) => void;
  readonly cancel: () => void;
  readonly clear: () => void;
}
