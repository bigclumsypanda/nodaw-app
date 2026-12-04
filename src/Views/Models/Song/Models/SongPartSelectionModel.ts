import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";

import type { SongPartClickMode } from "../Types/SongPartClickMode";
import type { SongPartSpan } from "../Types/SongPartSpan";
import type { SongPartRef, SongSelection } from "../Types/SongSelection";
import { SongSelectionChanges } from "./SongSelectionChanges";

export class SongPartSelectionModel
{
  static modeOf(event: { readonly shiftKey: boolean; readonly ctrlKey: boolean; readonly metaKey: boolean }): SongPartClickMode
  {
    if (event.shiftKey) {
      return "range";
    }

    return event.ctrlKey || event.metaKey ? "toggle" : "single";
  }

  static click(current: SongSelection, ref: SongPartRef, mode: SongPartClickMode, form: readonly SongPartRef[]): SongSelection
  {
    switch (mode) {
      case "single":
        return SongPartSelectionModel.single(current, ref);

      case "range":
        return SongPartSelectionModel.range(current, ref, form);

      case "toggle":
        return SongPartSelectionModel.toggle(current, ref, form);
    }
  }

  static span(selected: readonly SongPartRef[], form: readonly PlaybackFormPart[]): SongPartSpan | null
  {
    const chosen = form.filter((part) => selected.some((ref) => SongSelectionChanges.samePart(ref, part)));
    const first = chosen[0];
    const last = chosen[chosen.length - 1];

    return first === undefined || last === undefined ? null : { first, last };
  }

  private static single(current: SongSelection, ref: SongPartRef): SongSelection
  {
    const only = current.parts.length === 1 && SongSelectionChanges.samePart(current.parts[0] ?? null, ref);

    return only ? SongSelectionChanges.withoutPart(current) : { ...current, part: SongPartSelectionModel.plain(ref), parts: [SongPartSelectionModel.plain(ref)] };
  }

  private static range(current: SongSelection, ref: SongPartRef, form: readonly SongPartRef[]): SongSelection
  {
    const anchor = current.part ?? ref;
    const from = SongPartSelectionModel.indexOf(form, anchor);
    const to = SongPartSelectionModel.indexOf(form, ref);

    if (from === -1 || to === -1) {
      return SongPartSelectionModel.single({ ...current, parts: [] }, ref);
    }

    const parts = form.slice(Math.min(from, to), Math.max(from, to) + 1).map((part) => SongPartSelectionModel.plain(part));

    return { ...current, part: SongPartSelectionModel.plain(anchor), parts };
  }

  private static toggle(current: SongSelection, ref: SongPartRef, form: readonly SongPartRef[]): SongSelection
  {
    const selected = (part: SongPartRef): boolean => current.parts.some((candidate) => SongSelectionChanges.samePart(candidate, part));

    if (!selected(ref)) {
      const parts = form.filter((part) => selected(part) || SongSelectionChanges.samePart(ref, part)).map((part) => SongPartSelectionModel.plain(part));

      return { ...current, part: SongPartSelectionModel.plain(ref), parts };
    }

    const rest = current.parts.filter((candidate) => !SongSelectionChanges.samePart(candidate, ref));
    const anchor = SongSelectionChanges.samePart(current.part, ref) ? (rest[rest.length - 1] ?? null) : current.part;

    return rest.length === 0 ? SongSelectionChanges.withoutPart(current) : { ...current, part: anchor, parts: rest };
  }

  private static indexOf(form: readonly SongPartRef[], ref: SongPartRef): number
  {
    return form.findIndex((part) => SongSelectionChanges.samePart(ref, part));
  }

  private static plain(ref: SongPartRef): SongPartRef
  {
    return { section: ref.section, occurrence: ref.occurrence, variant: ref.variant ?? null };
  }
}
