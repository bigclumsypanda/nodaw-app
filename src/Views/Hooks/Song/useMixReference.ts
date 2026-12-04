import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";
import { DemoClipPlayer } from "@/Views/Lib/Audio/DemoClipPlayer";
import type { MixReferenceControls } from "@/Views/Models/Song/Interfaces/MixReferenceControls";
import { MixDrawerCommands } from "@/Views/Models/Song/Models/MixDrawerCommands";

import type { MixReferenceInput } from "./Interfaces/MixReferenceInput";

export function useMixReference(input: MixReferenceInput): MixReferenceControls | null
{
  const { analysis, projectFiles, reference, apply, onError } = input;
  const player = useMemo(() => new DemoClipPlayer(), []);
  const generation = useRef(0);
  const [playing, setPlaying] = useState(false);
  const asset = reference?.asset ?? null;
  const audio = asset === null ? undefined : projectFiles.assets.sample(asset);

  useEffect(() => () => {
    generation.current += 1;
    player.dispose();
  }, [player]);

  const fail = useCallback((error: unknown): void => onError(error instanceof Error ? error.message : String(error)), [onError]);

  const pick = useCallback((): void => {
    void analysis?.pickReference().then((picked) => {
      if (picked === null) {
        return;
      }

      const asset = MixDrawerCommands.referenceAsset(picked);

      projectFiles.assets.addSample(asset, Base64Bytes.decode(picked.base64));
      apply(MixDrawerCommands.setReference({ name: picked.name, asset, profile: picked.profile }));
    }).catch(fail);
  }, [analysis, apply, fail, projectFiles]);

  const remeasure = useCallback((): void => {
    if (reference === null || audio === undefined) {
      return;
    }

    void analysis?.measureReference(Base64Bytes.encode(audio)).then((profile) => {
      apply(MixDrawerCommands.setReference({ name: reference.name, asset: reference.asset, profile }));
    }).catch(fail);
  }, [analysis, apply, audio, fail, reference]);

  const toggle = useCallback((): void => {
    generation.current += 1;

    if (playing || audio === undefined) {
      player.stop();
      setPlaying(false);

      return;
    }

    const current = generation.current;

    setPlaying(true);

    void player.play({ base64: Base64Bytes.encode(audio), isCurrent: () => generation.current === current, onEnded: () => setPlaying(false) }).catch((error: unknown) => {
      setPlaying(false);
      fail(error);
    });
  }, [audio, fail, player, playing]);

  if (analysis === undefined) {
    return null;
  }

  return { pick, remeasure: audio === undefined ? null : remeasure, toggle: audio === undefined ? null : toggle, playing };
}
