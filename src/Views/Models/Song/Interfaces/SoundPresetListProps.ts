import type { SoundTrial } from "@/Views/Hooks/Song/Interfaces/SoundTrial";

import type { SoundBrowserRow } from "../Types/SoundBrowserRow";

export interface SoundPresetListProps
{
  readonly rows: readonly SoundBrowserRow[];
  readonly current: string | null;
  readonly trial: SoundTrial;
  readonly testIdOf: (row: SoundBrowserRow) => string;
  readonly empty: string;
}
