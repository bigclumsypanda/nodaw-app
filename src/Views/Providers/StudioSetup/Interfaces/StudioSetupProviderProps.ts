import type { ReactNode } from "react";

import type { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import type { ContentPort } from "@/Application/Ports/Interfaces/ContentPort";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";
import type { PluginInstallPort } from "@/Application/Ports/Interfaces/PluginInstallPort";

export interface StudioSetupProviderProps
{
  readonly bridge:
    & Pick<ContentPort, "download" | "cancelDownload" | "listenForContentProgress" | "freeSpace">
    & Pick<PluginInstallPort, "listenForPluginInstallProgress">
    & Pick<OAuthLoopbackPort, "openExternalUrl">;
  readonly installer: FreePluginInstaller;
  readonly onShow: () => void;
  readonly onLeave: () => void;
  readonly projectOpen: boolean;
  readonly onDone: () => void;
  readonly children: ReactNode;
}
