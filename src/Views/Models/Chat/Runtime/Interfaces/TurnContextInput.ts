import type { TurnContextFocus } from "@/Application/Agents/Interfaces/TurnContextFocus";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export interface TurnContextInput
{
  readonly project: ProjectFile | null;
  readonly activeSongId: string | null;
  readonly revision?: string | null;
  readonly focus?: TurnContextFocus | null;
  readonly takes?: ReadonlyMap<string, string>;
  readonly readiness?: string | null;
  readonly studio?: string | null;
}
