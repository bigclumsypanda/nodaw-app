import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";

export interface InstrumentAuditionInput
{
  readonly session: Pick<PlaybackSession, "previewPlan" | "endPreview"> | null;
  readonly content: () => ContentLookup;
}
