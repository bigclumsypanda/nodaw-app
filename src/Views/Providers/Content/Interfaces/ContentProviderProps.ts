import type { ReactNode } from "react";

import type { ContentPort } from "@/Application/Ports/Interfaces/ContentPort";

export interface ContentProviderProps
{
  readonly bridge: ContentPort;
  readonly children: ReactNode;
}
