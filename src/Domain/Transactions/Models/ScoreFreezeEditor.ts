import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { FreezeHelper } from "@/Domain/Music/Expansion/Models/FreezeHelper";
import type { NoteEvent, PerformedMarker, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreClipAddress } from "../Types/ScoreCommand";
import { ScoreClipAddressParser } from "./ScoreClipAddressParser";
import { ScoreClipLocator } from "./ScoreClipLocator";

export class ScoreFreezeEditor
{
  static freeze(score: Score, address: ScoreClipAddress): { score: Score; changed: string[]; inactiveMacros: string[]; error?: string }
  {
    const location = ScoreClipLocator.locate(score, address);

    if ("error" in location) {
      return { score, changed: [], inactiveMacros: [], error: location.error };
    }

    const source = ScoreFreezeEditor.sourceOf(location);

    if (source === null) {
      return { score, changed: [], inactiveMacros: [], error: `Nothing to freeze at \`${ScoreClipAddressParser.format(address)}\`.` };
    }

    if (source.kind === "notes") {
      return { score, changed: [], inactiveMacros: [], error: `Clip \`${ScoreClipAddressParser.format(address)}\` is already explicit notes.` };
    }

    const performed = ExpansionEngine.expand(score);
    const occurrence = location.mode === "override" ? location.occurrence : source.occurrence;
    const variant = location.mode === "variant" ? location.variant : source.variant;
    const marker = ScoreFreezeEditor.occurrenceMarker(performed, source.section, variant, occurrence);

    if (marker === null) {
      return { score, changed: [], inactiveMacros: [], error: `No matching occurrence to freeze for \`${source.section}\`.` };
    }

    const index = performed.markers.indexOf(marker);
    const range = { start: marker.startTick, end: performed.markers[index + 1]?.startTick ?? performed.durationTicks };

    const events = performed.events
      .filter((event): event is NoteEvent => event.kind === "note")
      .filter((event) =>
        event.source.track === source.track
        && event.source.section === source.section
        && (event.source.variant ?? null) === (marker.variant ?? null)
        && event.onsetTick >= range.start
        && event.onsetTick < range.end
      )
      .map((event) => ({ ...event, onsetTick: event.onsetTick - range.start }));

    if (events.length === 0) {
      return { score, changed: [], inactiveMacros: [], error: `Clip \`${ScoreClipAddressParser.format(address)}\` produces no notes to freeze.` };
    }

    const section = score.sections.find((candidate) => candidate.name === source.section);
    const meterNum = section?.meterNum ?? score.header.meterNum;
    const meterDen = section?.meterDen ?? score.header.meterDen;
    const barTicks = Math.round(meterNum * (4 / meterDen) * 960);
    const provenance = FreezeHelper.provenance({ kind: source.kind, refTarget: source.refTarget, pattern: source.pattern, seed: score.header.seed, gen: score.header.gen });
    const frozen = FreezeHelper.freeze({ track: source.track, section: source.section, occurrence, variant, events, provenance, barTicks });
    const body = frozen.split("\n").find((line) => line.includes("notes performed")) ?? "";
    const pattern = body.slice(body.indexOf('"') + 1, body.lastIndexOf('"'));

    const edited: ClipLine = {
      track: source.track,
      section: source.section,
      occurrence,
      variant,
      kind: "notes",
      refTarget: null,
      pattern,
      params: { ...FreezeHelper.performedParams(source.params), performed: true, from: provenance },
      line: source.line,
    };

    const removed = [source];
    const clips = [...score.clips.filter((clip) => !removed.includes(clip)), edited];

    const inactiveMacros = score.macros
      .filter((macro) => macro.track === source.track && macro.target.startsWith("gen."))
      .map((macro) => `${macro.track}.${macro.name}`);

    return {
      score: { ...score, clips },
      changed: [ScoreClipAddressParser.format({ track: edited.track, section: edited.section, occurrence: edited.occurrence, variant: edited.variant })],
      inactiveMacros,
    };
  }

  private static sourceOf(location: Exclude<ReturnType<typeof ScoreClipLocator.locate>, { readonly error: string }>): ClipLine | null
  {
    switch (location.mode) {
      case "inPlace":
        return location.clip;
      case "replace":
        return location.ref;
      case "override":
        return location.base;
      case "variant":
        return location.template;
      case "create":
        return null;
    }
  }

  private static occurrenceMarker(performed: PerformedScore, section: string, variant: string | null, occurrence: number | null): PerformedMarker | null
  {
    return performed.markers.find((marker) =>
      marker.section === section
      && (variant === null || marker.variant === variant)
      && (occurrence === null || marker.occurrence === occurrence)
    ) ?? null;
  }
}
