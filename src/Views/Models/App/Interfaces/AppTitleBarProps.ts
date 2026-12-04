import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";

import type { AppTitleBarProject } from "./AppTitleBarProject";

export interface AppTitleBarProps
{
  readonly bridge: NativeBridge;
  readonly platform: string;
  readonly project: AppTitleBarProject | null;
  readonly onOpenProject: () => void;
  readonly assistantOpen?: boolean;
  readonly onToggleAssistant?: () => void;
  readonly onOpenAbout: () => void;
  readonly onOpenErrorLog: () => void;
}
