import { EMPTY_SONG_SELECTION } from "@/Views/Models/Song/Config/SongSelectionDefaults";
import { SongLoopValue } from "@/Views/Models/Song/Models/SongLoopValue";
import { SongPartSelectionModel } from "@/Views/Models/Song/Models/SongPartSelectionModel";
import { SongSelectionChanges } from "@/Views/Models/Song/Models/SongSelectionChanges";
import type { SongPartClickMode } from "@/Views/Models/Song/Types/SongPartClickMode";
import type { SongPartSpan } from "@/Views/Models/Song/Types/SongPartSpan";
import type { SongPartRef } from "@/Views/Models/Song/Types/SongSelection";

import type { SongPartSelection } from "./Interfaces/SongPartSelection";
import type { SongPartSelectionInput } from "./Interfaces/SongPartSelectionInput";

export function useSongPartSelection(input: SongPartSelectionInput): SongPartSelection
{
  const { parts, selection, onSelectionChange, session, engineLoop, loopValue, onLoopValue, onLoopRangeLabel } = input;

  const loop = (span: SongPartSpan): void => {
    onLoopValue(SongLoopValue.of(span.first));
    onLoopRangeLabel(span.first === span.last ? span.first.label : `${span.first.label} – ${span.last.label}`);

    if (span.first === span.last) {
      void session.loopSection(span.first.section, span.first.occurrence, span.first.variant);

      return;
    }

    void session.loopFrames(span.first.startFrame, span.last.endFrame);
  };

  const stopLoop = (): void => {
    onLoopValue("off");
    onLoopRangeLabel("");
    void session.clearLoop();
  };

  const selectPart = (ref: SongPartRef, mode: SongPartClickMode): void => {
    const next = SongPartSelectionModel.click(selection, ref, mode, parts);
    const span = SongPartSelectionModel.span(next.parts, parts);

    onSelectionChange(next);

    if (span !== null) {
      loop(span);

      return;
    }

    stopSelectionLoop();
  };

  const stopSelectionLoop = (): void => {
    const previous = SongPartSelectionModel.span(selection.parts, parts);

    if (previous !== null && loopValue === SongLoopValue.of(previous.first)) {
      stopLoop();
    }
  };

  const clearSelection = (): void => {
    onSelectionChange(EMPTY_SONG_SELECTION);
    stopSelectionLoop();
  };

  const toggleLoop = (): void => {
    if (loopValue !== "off" || engineLoop !== null) {
      stopLoop();

      return;
    }

    const first = parts[0];
    const span = SongPartSelectionModel.span(selection.parts, parts) ?? (first === undefined ? null : { first, last: first });

    if (span !== null) {
      loop(span);
    }
  };

  const jumpPart = (direction: -1 | 1): void => {
    if (parts.length === 0) {
      return;
    }

    const currentIndex = parts.findIndex((part) => SongSelectionChanges.samePart(selection.part, part));
    const fallback = direction > 0 ? 0 : parts.length - 1;
    const target = currentIndex === -1 ? fallback : currentIndex + direction;
    const next = parts[Math.min(Math.max(target, 0), parts.length - 1)];

    if (next === undefined) {
      return;
    }

    const ref = { section: next.section, occurrence: next.occurrence, variant: next.variant };

    onSelectionChange((current) => ({ ...current, part: ref, parts: [ref] }));
    void session.seek(next.startFrame);
  };

  return { selectPart, clearSelection, toggleLoop, stopLoop, jumpPart };
}
