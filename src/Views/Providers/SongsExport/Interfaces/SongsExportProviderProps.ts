import type { ReactNode } from "react";

import type { SongsExporter } from "@/Application/Songs/Models/SongsExporter";

export interface SongsExportProviderProps
{
  readonly exporter: Pick<SongsExporter, "export" | "cancel">;
  readonly projectId: string | null;
  readonly onShow: (view: "songs") => void;
  readonly children: ReactNode;
}
