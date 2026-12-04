import type { FreezeNote } from "@/Domain/Music/Expansion/Interfaces/FreezeInput";
import { FreezeHelper } from "@/Domain/Music/Expansion/Models/FreezeHelper";
import { NotesClipLoop } from "@/Domain/Music/Expansion/Models/NotesClipLoop";
import { NotesParser } from "@/Domain/Music/Expansion/Models/NotesParser";
import type { ClipKind, ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { SCORE_GENERATOR_KINDS } from "../Config/ScoreGeneratorKinds";
import type { ScoreClipAddress, ScoreNote } from "../Types/ScoreCommand";
import { ScoreClipAddressParser } from "./ScoreClipAddressParser";
import { ScoreClipLocator } from "./ScoreClipLocator";

export class ScoreClipNotesEditor
{
  static edit(score: Score, address: ScoreClipAddress, notes: ReadonlyArray<ScoreNote>, provenance?: string): { score: Score; changed: string[]; inactiveMacros: string[]; error?: string }
  {
    const location = ScoreClipLocator.locate(score, address);

    if ("error" in location) {
      return { score, changed: [], inactiveMacros: [], error: location.error };
    }

    const source = ScoreClipNotesEditor.sourceOf(location);
    const generator = source !== null && ScoreClipNotesEditor.isGenerator(source.kind);
    const barTicks = ScoreClipNotesEditor.barTicksFor(score, address.section);
    const pattern = FreezeHelper.serialize(notes.map((note) => ScoreClipNotesEditor.toFreezeNote(note)), barTicks);
    const params = ScoreClipNotesEditor.paramsFor(source, generator, provenance, score);

    if (params["performed"] !== true) {
      ScoreClipNotesEditor.markRepeat(params, { pattern, barTicks, sectionBars: ScoreClipNotesEditor.sectionBars(score, address) });
    }

    const edited: ClipLine = {
      track: source?.track ?? address.track,
      section: source?.section ?? address.section,
      occurrence: location.mode === "override" ? location.occurrence : source?.occurrence ?? address.occurrence,
      variant: location.mode === "variant" ? location.variant : source?.variant ?? address.variant,
      kind: "notes",
      refTarget: null,
      pattern,
      params,
      line: source?.line ?? 0,
    };

    const removed: ClipLine[] = [];

    if (location.mode === "inPlace") {
      removed.push(location.clip);
    } else if (location.mode === "replace") {
      removed.push(location.ref);
    }

    return {
      score: { ...score, clips: [...score.clips.filter((clip) => !removed.includes(clip)), edited] },
      changed: [ScoreClipAddressParser.format({ track: edited.track, section: edited.section, occurrence: edited.occurrence, variant: edited.variant })],
      inactiveMacros: [],
    };
  }

  private static sourceOf(location: ReturnType<typeof ScoreClipLocator.locate>): ClipLine | null
  {
    if ("error" in location) {
      return null;
    }

    switch (location.mode) {
      case "inPlace":
      case "replace":
        return location.clip;
      case "override":
        return location.base;
      case "variant":
        return location.template;
      case "create":
        return null;
    }
  }

  private static paramsFor(source: ClipLine | null, generator: boolean, provenance: string | undefined, score: Score): Readonly<Record<string, string | number | boolean>>
  {
    const params = FreezeHelper.performedParams(source?.params ?? {});
    const wasFrozen = params["performed"] === true;

    if (!generator && !wasFrozen) {
      return params;
    }

    params["performed"] = true;

    const carried = typeof params["from"] === "string" ? params["from"] : undefined;
    const from = provenance ?? carried ?? (source === null ? undefined : ScoreClipNotesEditor.provenanceOf(source, score));

    if (from !== undefined) {
      params["from"] = from;
    }

    return params;
  }

  private static markRepeat(params: Record<string, string | number | boolean>, written: { readonly pattern: string; readonly barTicks: number; readonly sectionBars: number }): void
  {
    const passBars = NotesClipLoop.passBars(NotesParser.parse(written.pattern, 3840), written.barTicks);

    if (passBars < written.sectionBars) {
      params["repeat"] = "off";

      return;
    }

    delete params["repeat"];
  }

  private static sectionBars(score: Score, address: ScoreClipAddress): number
  {
    const entries = score.form.filter((entry) => entry.section === address.section && (address.variant === null || entry.variant === address.variant));
    const entry = entries.find((candidate) => candidate.occurrence === address.occurrence) ?? entries[0];

    return entry?.bars ?? 0;
  }

  private static provenanceOf(source: ClipLine, score: Score): string
  {
    return FreezeHelper.provenance({ kind: source.kind, refTarget: source.refTarget, pattern: source.pattern, seed: score.header.seed, gen: score.header.gen });
  }

  private static isGenerator(kind: ClipKind): boolean
  {
    return kind === "ref" || SCORE_GENERATOR_KINDS.includes(kind);
  }

  private static barTicksFor(score: Score, section: string): number
  {
    const definition = score.sections.find((candidate) => candidate.name === section);
    const meterNum = definition?.meterNum ?? score.header.meterNum;
    const meterDen = definition?.meterDen ?? score.header.meterDen;

    return Math.round(meterNum * (4 / meterDen) * 960);
  }

  private static toFreezeNote(note: ScoreNote): FreezeNote
  {
    return { midi: note.midi, onsetTick: note.onsetTick, durationTicks: note.durationTicks, velocity: note.velocity, articulation: note.articulation ?? null, technique: note.technique ?? null };
  }
}
