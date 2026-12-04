import type { ClipStyleView } from "../Types/ClipStyleView";
import type { TrackArticulations } from "../Types/TrackArticulations";

export interface ClipPlayPanelProps
{
  readonly view: ClipStyleView | null;
  readonly onChange: (params: Readonly<Record<string, string | number>>, remove: readonly string[], pattern?: string) => void;
  readonly articulations: TrackArticulations | null;
  readonly articulation: string | null;
  readonly onArticulation: (value: string) => void;
}
