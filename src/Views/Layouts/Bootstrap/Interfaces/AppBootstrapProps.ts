import type { McpServices } from "@/Application/Mcp/Interfaces/McpServices";
import type { DatabaseService } from "@/Application/Persistence/Interfaces/DatabaseService";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import type { ThemeMode } from "@/Application/Preferences/Types/ThemeMode";
import type { PiAppRuntime } from "@/Application/Providers/Pi/Interfaces/PiAppRuntime";

export interface AppBootstrapProps
{
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly bridge: NativeBridge;
  readonly persistence: DatabaseService;
  readonly preferences: PreferencesService;
  readonly piRuntime: PiAppRuntime;
  readonly mcpServices: McpServices;
  readonly initialThemeMode: ThemeMode;
  readonly initialInterfaceScale: number;
}
