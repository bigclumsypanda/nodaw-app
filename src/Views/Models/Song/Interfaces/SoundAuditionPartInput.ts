import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";

import type { SongPartRef } from "../Types/SongSelection";

export interface SoundAuditionPartInput
{
  readonly track: string;
  readonly parts: readonly PlaybackFormPart[];
  readonly performed: PerformedScore | null;
  readonly selectedPart: SongPartRef | null;
}
