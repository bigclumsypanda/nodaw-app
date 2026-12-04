import type { AppHealth } from "@/Application/Ports/Interfaces/AppHealth";
import type { AppMetadata } from "@/Application/Ports/Interfaces/AppMetadata";
import type { PickedPath } from "@/Application/Ports/Interfaces/PickedPath";
import type { SystemMemory } from "@/Application/Ports/Interfaces/SystemMemory";
import type { ExternalOpenListener } from "@/Application/Ports/Types/ExternalOpenListener";

export interface AppLifecycleAdapterPort
{
  getAppMetadata(): Promise<AppMetadata>;
  getAppHealth(): Promise<AppHealth>;
  getMemoryUsage(): Promise<number | null>;
  getCpuUsage(): Promise<number | null>;
  getSystemMemory(): Promise<SystemMemory | null>;
  exportDiagnostics(content: string, suggestedName?: string): Promise<PickedPath | null>;
  listenForExternalOpens(listener: ExternalOpenListener): Promise<() => void>;
  listenForCloseRequested(handler: () => Promise<void>): Promise<() => void>;
}
