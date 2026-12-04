import type { PluginHostEvent } from "@/Application/Ports/Interfaces/PluginHostEvent";

export interface OpeningPluginSource
{
  readonly listen: (listener: (event: PluginHostEvent) => void) => Promise<() => void>;
  readonly nameOf: (plugin: string) => string;
}
