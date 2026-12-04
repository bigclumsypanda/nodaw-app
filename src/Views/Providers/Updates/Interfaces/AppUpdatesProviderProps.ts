import type { ReactNode } from "react";

import type { AppUpdateService } from "@/Application/Updates/Models/AppUpdateService";

export interface AppUpdatesProviderProps
{
  readonly service: AppUpdateService;
  readonly children: ReactNode;
}
