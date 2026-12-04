import type { PluginFormat } from "./PluginFormat";

export interface ProjectPluginLock
{
  readonly id: string;
  readonly version: string;
  readonly vendor: string;
  readonly name: string;
  readonly format: PluginFormat;
}
