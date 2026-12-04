import type { RenderAheadOpeningReport } from "@/Application/Audio/Interfaces/RenderAheadOpeningReport";
import type { OpeningProgress } from "@/Views/Models/App/Interfaces/OpeningProgress";

export interface ProjectOpening
{
  readonly name: string | null;
  readonly phase: "file" | "song" | "switch";
  readonly progress: OpeningProgress;
  readonly tracks: RenderAheadOpeningReport | null;
  readonly skip: () => void;
  readonly named: (name: string, open: () => Promise<void>) => Promise<void>;
}
