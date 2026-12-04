import { useEffect } from "react";

import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import { SongLoopValue } from "@/Views/Models/Song/Models/SongLoopValue";

export function useEngineLoopRestore(
  engineLoop: { readonly start: number; readonly end: number } | null,
  parts: readonly PlaybackFormPart[],
  onLoopValue: (value: string) => void,
  onLoopRangeLabel: (label: string) => void,
): void
{
  useEffect(() => {
    if (engineLoop === null) {
      onLoopValue("off");
      onLoopRangeLabel("");

      return;
    }

    const exact = parts.find((part) => part.startFrame === engineLoop.start && part.endFrame === engineLoop.end);
    const inside = parts.filter((part) => part.startFrame < engineLoop.end && part.endFrame > engineLoop.start);
    const first = inside[0];
    const last = inside[inside.length - 1];
    const anchor = exact ?? first;

    onLoopValue(anchor === undefined ? "off" : SongLoopValue.of(anchor));

    if (first === undefined || last === undefined) {
      onLoopRangeLabel("");

      return;
    }

    onLoopRangeLabel(first === last ? first.label : `${first.label} – ${last.label}`);
  }, [engineLoop, parts, onLoopValue, onLoopRangeLabel]);
}
