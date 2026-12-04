import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";

import type { SoundAuditionPartInput } from "../Interfaces/SoundAuditionPartInput";
import { SongSelectionChanges } from "./SongSelectionChanges";

export class SoundAuditionPart
{
  static of({ track, parts, performed, selectedPart }: SoundAuditionPartInput): PlaybackFormPart | null
  {
    const played = new Set<string>();

    for (const event of performed?.events ?? []) {
      if (event.kind === "note" && event.source.track === track) {
        played.add(`${event.source.section}#${event.source.occurrence}/${event.source.variant ?? ""}`);
      }
    }

    const plays = (part: PlaybackFormPart): boolean => played.has(`${part.section}#${part.occurrence}/${part.variant ?? ""}`);
    const selected = parts.find((part) => SongSelectionChanges.samePart(selectedPart, part) && plays(part));

    return selected ?? parts.find(plays) ?? parts[0] ?? null;
  }
}
