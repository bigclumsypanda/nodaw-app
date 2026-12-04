import { useCallback, useEffect, useRef, useState } from "react";

import { SoundEffectPlans } from "@/Application/SoundEffects/Models/SoundEffectPlans";
import { SOUND_EFFECT_PREVIEW } from "@/Views/Models/SoundEffects/Config/SoundEffectsViewConfig";
import type { SoundEffectPreview } from "@/Views/Models/SoundEffects/Interfaces/SoundEffectPreview";
import type { SoundEffectPreviewInput } from "@/Views/Models/SoundEffects/Interfaces/SoundEffectPreviewInput";
import type { SoundEffectView } from "@/Views/Models/SoundEffects/Types/SoundEffectView";

export function useSoundEffectPreview({ session, assets, library, content, onError }: SoundEffectPreviewInput): SoundEffectPreview
{
  const [playing, setPlaying] = useState<{ readonly name: string; readonly index: number } | null>(null);
  const timer = useRef<number | null>(null);

  const clearTimer = (): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const stop = useCallback((): void => {
    clearTimer();
    setPlaying(null);
    void session.endPreview();
  }, [session]);

  const play = useCallback((view: SoundEffectView, index: number): void => {
    clearTimer();
    setPlaying({ name: view.effect.name, index });

    void SoundEffectPlans.variant(view.effect, index, { assets, library, content: content() }).then(async (plan) => {
      const milliseconds = (plan.durationFrames / plan.sampleRate) * 1000 + SOUND_EFFECT_PREVIEW.tailMs;

      timer.current = window.setTimeout(() => {
        timer.current = null;
        setPlaying(null);
        void session.endPreview();
      }, Math.min(Math.max(milliseconds, SOUND_EFFECT_PREVIEW.minMs), SOUND_EFFECT_PREVIEW.maxMs));

      await session.previewPlan(plan);
    }).catch((error: unknown) => {
      setPlaying(null);
      onError(error instanceof Error ? error.message : String(error));
    });
  }, [assets, content, library, onError, session]);

  useEffect(() => () => clearTimer(), []);

  return { playing, play, stop };
}
