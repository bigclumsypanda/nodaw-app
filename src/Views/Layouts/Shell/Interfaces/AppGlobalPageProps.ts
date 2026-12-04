import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { PiAppRuntime } from "@/Application/Providers/Pi/Interfaces/PiAppRuntime";
import type { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";

import type { AppGlobalView } from "../Types/AppGlobalView";

export interface AppGlobalPageProps
{
  readonly view: AppGlobalView;
  readonly bridge: NativeBridge;
  readonly piRuntime: PiAppRuntime;
  readonly mcpServer: McpServerController;
  readonly plugins: PluginServices;
  readonly playback: PlaybackSession;
}
