import type { Dispatch, SetStateAction } from "react";

import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";

export interface SongPartSelectionInput
{
  readonly parts: readonly PlaybackFormPart[];
  readonly selection: SongSelection;
  readonly onSelectionChange: Dispatch<SetStateAction<SongSelection>>;
  readonly session: PlaybackSession;
  readonly engineLoop: { readonly start: number; readonly end: number } | null;
  readonly loopValue: string;
  readonly onLoopValue: (value: string) => void;
  readonly onLoopRangeLabel: (label: string) => void;
}
