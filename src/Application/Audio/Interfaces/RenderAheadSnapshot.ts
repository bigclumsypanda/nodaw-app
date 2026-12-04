import type { RenderAheadMode } from "../Types/RenderAheadMode";
import type { RenderAheadOpeningReport } from "./RenderAheadOpeningReport";

export interface RenderAheadSnapshot
{
  readonly mode: RenderAheadMode;
  readonly tracks: ReadonlyMap<string, "prepared" | "preparing">;
  readonly done: number;
  readonly total: number;
  readonly opening: RenderAheadOpeningReport | null;
}
