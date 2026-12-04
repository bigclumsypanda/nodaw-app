import { useCallback, useMemo, useState } from "react";

import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { SongsExportOptions } from "@/Application/Songs/Interfaces/SongsExportOptions";
import type { SongsExporter } from "@/Application/Songs/Models/SongsExporter";
import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";
import type { SongsExportRun } from "@/Views/Models/Song/Interfaces/SongsExportRun";

interface RunState
{
  readonly running: boolean;
  readonly step: SongsExportStep | null;
  readonly result: ExportSongsResult | null;
  readonly error: string | null;
}

const IDLE: RunState = { running: false, step: null, result: null, error: null };

export function useSongsExportRun(exporter: Pick<SongsExporter, "export" | "cancel">): SongsExportRun
{
  const [state, setState] = useState<RunState>(IDLE);

  const start = useCallback((options: SongsExportOptions) => {
    setState({ ...IDLE, running: true });

    exporter
      .export(options, (step) => setState((current) => ({ ...current, step })))
      .then((result) => setState({ ...IDLE, result }))
      .catch((reason: unknown) => setState({ ...IDLE, error: reason instanceof Error ? reason.message : String(reason) }));
  }, [exporter]);

  const cancel = useCallback(() => void exporter.cancel(), [exporter]);
  const clear = useCallback(() => setState((current) => (current.running ? current : IDLE)), []);

  return useMemo(() => ({ ...state, start, cancel, clear }), [state, start, cancel, clear]);
}
