import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { SoundEffectAssets } from "@/Application/SoundEffects/Interfaces/SoundEffectAssets";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

export interface SoundEffectPreviewInput
{
  readonly session: Pick<PlaybackSession, "previewPlan" | "endPreview">;
  readonly assets: SoundEffectAssets;
  readonly library: SoundEffectLibrary;
  readonly content: () => ContentLookup;
  readonly onError: (message: string) => void;
}
