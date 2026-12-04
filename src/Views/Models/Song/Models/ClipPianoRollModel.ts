import type { ControlEvent, NoteEvent, PerformedMarker, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { THEORY_DATA } from "@/Domain/Music/Theory/Config/TheoryData";
import { ChordResolver } from "@/Domain/Music/Theory/Models/ChordResolver";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";
import { SCORE_GENERATOR_KINDS } from "@/Domain/Transactions/Config/ScoreGeneratorKinds";
import { ScoreClipLocator } from "@/Domain/Transactions/Models/ScoreClipLocator";

import { CLIP_DRAWER_EMPTY_RANGE, CLIP_DRAWER_MAX_ROWS, CLIP_DRAWER_RANGE_PADDING, CLIP_DRAWER_STEP_TICKS } from "../Config/ClipDrawerConfig";
import type { ClipChordBar } from "../Types/ClipChordBar";
import type { ClipControl } from "../Types/ClipControl";
import type { ClipNote } from "../Types/ClipNote";
import type { ClipPianoRoll } from "../Types/ClipPianoRoll";
import type { ClipSelection } from "../Types/ClipSelection";

export class ClipPianoRollModel
{
  static build(parsed: Score, performed: PerformedScore, selection: ClipSelection, playable: readonly [number, number] | null = null): ClipPianoRoll
  {
    const location = ScoreClipLocator.locate(parsed, selection);
    const error = "error" in location ? location.error : null;
    const clip = ClipPianoRollModel.clipOf(location);
    const marker = ClipPianoRollModel.markerFor(performed, selection);
    const barTicks = ClipPianoRollModel.barTicks(parsed, selection.section);
    const bars = marker?.bars ?? ClipPianoRollModel.formBars(parsed, selection);
    const startTick = marker?.startTick ?? 0;
    const endTick = marker === null ? bars * barTicks : ClipPianoRollModel.endTickOf(performed, marker);
    const key = ClipPianoRollModel.keyOf(parsed, selection.section);
    const clipArticulation = typeof clip?.params["articulation"] === "string" ? clip.params["articulation"] : null;
    const notes = ClipPianoRollModel.notesOf(performed, selection, marker, { startTick, endTick, clipArticulation });
    const controls = ClipPianoRollModel.controlsOf(performed, selection, marker, startTick, endTick);
    const pitchRange = ClipPianoRollModel.pitchRange(notes, playable);
    const kind = clip?.kind ?? null;
    const generator = kind === "ref" || (kind !== null && SCORE_GENERATOR_KINDS.includes(kind));

    return {
      address: selection,
      hasClip: clip !== null,
      kind,
      generator,
      frozen: (kind === "notes" || kind === "abc") && clip?.params["performed"] === true,
      clipArticulation,
      notes,
      controls,
      chords: ClipPianoRollModel.chordsOf(parsed, selection.section, selection.variant, bars, key.tonicPc),
      bars,
      barTicks,
      stepTicks: CLIP_DRAWER_STEP_TICKS,
      startTick,
      endTick,
      lowMidi: pitchRange.low,
      highMidi: pitchRange.high,
      tonicPc: key.tonicPc,
      scalePcs: key.scalePcs,
      keyLabel: `${key.tonic} ${key.mode}`,
      error,
    };
  }

  private static clipOf(location: ReturnType<typeof ScoreClipLocator.locate>): ClipLine | null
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

  private static markerFor(performed: PerformedScore, selection: ClipSelection): PerformedMarker | null
  {
    const candidates = performed.markers.filter((marker) => marker.section === selection.section);

    if (selection.occurrence !== null) {
      return candidates.find((marker) => marker.occurrence === selection.occurrence && (selection.variant === null || marker.variant === selection.variant)) ?? null;
    }

    if (selection.variant !== null) {
      return candidates.find((marker) => marker.variant === selection.variant) ?? null;
    }

    return candidates.find((marker) => marker.variant === null) ?? candidates[0] ?? null;
  }

  private static endTickOf(performed: PerformedScore, marker: PerformedMarker): number
  {
    const index = performed.markers.indexOf(marker);

    return performed.markers[index + 1]?.startTick ?? performed.durationTicks;
  }

  private static formBars(parsed: Score, selection: ClipSelection): number
  {
    const entry = parsed.form.find((candidate) => candidate.section === selection.section && (selection.variant === null || candidate.variant === selection.variant));

    return entry?.bars ?? 0;
  }

  private static notesOf(
    performed: PerformedScore,
    selection: ClipSelection,
    marker: PerformedMarker | null,
    span: { startTick: number; endTick: number; clipArticulation: string | null },
  ): readonly ClipNote[]
  {
    const { startTick, endTick, clipArticulation } = span;

    if (marker === null) {
      return [];
    }

    return performed.events
      .filter((event): event is NoteEvent => event.kind === "note")
      .filter((event) => ClipPianoRollModel.inClip(event, selection, marker, startTick, endTick))
      .map((event) => ({
        id: event.id,
        midi: event.midi,
        onsetTick: event.onsetTick - startTick,
        durationTicks: event.durationTicks,
        velocity: event.velocity,
        articulation: event.articulation,
        technique: event.technique === undefined || event.technique === clipArticulation ? null : event.technique,
      }))
      .sort((a, b) => a.onsetTick - b.onsetTick || a.midi - b.midi);
  }

  private static controlsOf(performed: PerformedScore, selection: ClipSelection, marker: PerformedMarker | null, startTick: number, endTick: number): readonly ClipControl[]
  {
    if (marker === null) {
      return [];
    }

    return performed.events
      .filter((event): event is ControlEvent => event.kind === "cc")
      .filter((event) => ClipPianoRollModel.inClip(event, selection, marker, startTick, endTick))
      .map((event) => ({ id: event.id, controller: event.controller, value: event.value, onsetTick: event.onsetTick - startTick }))
      .sort((a, b) => a.onsetTick - b.onsetTick);
  }

  private static inClip(event: NoteEvent | ControlEvent, selection: ClipSelection, marker: PerformedMarker, startTick: number, endTick: number): boolean
  {
    return event.source.track === selection.track
      && event.source.section === selection.section
      && event.source.occurrence === marker.occurrence
      && (event.source.variant ?? null) === (marker.variant ?? null)
      && event.onsetTick >= startTick
      && event.onsetTick < endTick;
  }

  private static pitchRange(notes: readonly ClipNote[], playable: readonly [number, number] | null): { low: number; high: number }
  {
    const first = notes[0];
    const empty = ClipPianoRollModel.emptyRange(playable);
    let low = first?.midi ?? empty.low;
    let high = first?.midi ?? empty.high;

    for (const note of notes) {
      low = Math.min(low, note.midi);
      high = Math.max(high, note.midi);
    }

    const center = (low + high) / 2;

    low = Math.floor(Math.min(low - CLIP_DRAWER_RANGE_PADDING, center - 18) / 12) * 12;
    high = Math.ceil((Math.max(high + CLIP_DRAWER_RANGE_PADDING, center + 18) + 1) / 12) * 12 - 1;
    low = Math.max(0, low);
    high = Math.min(127, high);

    if (high - low + 1 <= CLIP_DRAWER_MAX_ROWS) {
      return { low, high };
    }

    const start = Math.min(Math.max(Math.round(center) - Math.floor(CLIP_DRAWER_MAX_ROWS / 2), 0), 128 - CLIP_DRAWER_MAX_ROWS);

    return { low: start, high: start + CLIP_DRAWER_MAX_ROWS - 1 };
  }

  private static keyOf(parsed: Score, section: string): { tonic: string; mode: string; tonicPc: number; scalePcs: readonly number[] }
  {
    const definition = parsed.sections.find((candidate) => candidate.name === section);
    const tonic = definition?.keyTonic ?? parsed.header.keyTonic;
    const mode = definition?.keyMode ?? parsed.header.keyMode;
    const tonicPc = MidiPitch.tonicPc(tonic) ?? 0;
    const intervals = THEORY_DATA.modeIntervals[mode] ?? THEORY_DATA.modeIntervals["ionian"] ?? [];

    return { tonic, mode, tonicPc, scalePcs: intervals.map((interval) => (tonicPc + interval) % 12) };
  }

  private static chordsOf(parsed: Score, section: string, variant: string | null, bars: number, tonicPc: number): readonly ClipChordBar[]
  {
    const line = parsed.chords.find((candidate) => candidate.section === section && (candidate.variant ?? null) === (variant ?? null))
      ?? parsed.chords.find((candidate) => candidate.section === section && candidate.variant === null);

    const out: ClipChordBar[] = [];

    for (let bar = 0; bar < bars; bar += 1) {
      const symbol = line?.symbols[bar % Math.max(1, line.symbols.length)] ?? "NC";
      const resolved = ChordResolver.isNoChord(symbol) ? null : (ChordResolver.resolveRoman(symbol, tonicPc) ?? ChordResolver.resolveSymbol(symbol));

      out.push({ index: bar, symbol, tonePcs: resolved === null ? [] : resolved.intervals.map((interval) => (resolved.rootPc + interval) % 12) });
    }

    return out;
  }

  private static barTicks(parsed: Score, section: string): number
  {
    const definition = parsed.sections.find((candidate) => candidate.name === section);
    const meterNum = definition?.meterNum ?? parsed.header.meterNum;
    const meterDen = definition?.meterDen ?? parsed.header.meterDen;

    return Math.round(meterNum * (4 / meterDen) * 960);
  }

  private static emptyRange(playable: readonly [number, number] | null): { low: number; high: number }
  {
    const span = CLIP_DRAWER_EMPTY_RANGE.high - CLIP_DRAWER_EMPTY_RANGE.low;

    if (playable === null) {
      return CLIP_DRAWER_EMPTY_RANGE;
    }

    if (playable[1] - playable[0] <= span) {
      return { low: playable[0], high: playable[1] };
    }

    const low = Math.min(Math.max(CLIP_DRAWER_EMPTY_RANGE.low, playable[0]), playable[1] - span);

    return { low, high: low + span };
  }
}
