import type { SystemMemory } from "@/Application/Ports/Interfaces/SystemMemory";

export interface AppMemoryView
{
  readonly bytes: number | null;
  readonly history: readonly number[];
  readonly system: SystemMemory | null;
}
