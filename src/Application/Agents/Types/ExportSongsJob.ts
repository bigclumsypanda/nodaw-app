import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";

import type { NoDawToolOutcome } from "./NoDawToolOutcome";

export type ExportSongsJob = {
  readonly id: string;
  readonly total: number;
  readonly controller: AbortController;
  readonly done: Promise<NoDawToolOutcome>;
  step: SongsExportStep | null;
};
