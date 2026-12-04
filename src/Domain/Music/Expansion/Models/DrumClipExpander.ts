import { DRUM_LANES, GHOST_VELOCITY_SCALE } from "../../Expansion/Config/DrumLanes";
import { DRUM_GRACES } from "../../Expansion/Config/DrumPerformanceData";
import { SIXTEENTH_TICKS } from "../../Expansion/Config/GrooveTemplatesData";
import { DeterministicRandom } from "../../Expansion/Models/DeterministicRandom";
import { ExpandHelpers } from "../../Expansion/Models/ExpandHelpers";
import { GroovePerformer } from "../../Expansion/Models/GroovePerformer";
import { MiniNotation } from "../../Expansion/Models/MiniNotation";
import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { DrumHit } from "../../Expansion/Types/DrumHit";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { DrumFillBuilder } from "./DrumFillBuilder";
import { DrumGhostNotes } from "./DrumGhostNotes";
import { DrumNoteShaper } from "./DrumNoteShaper";

export class DrumClipExpander
{
  private static readonly HAT_LANES: readonly string[] = ["h", "hh", "o", "p"];
  private static readonly CYMBAL_LANES: readonly string[] = ["r", "rb", "c", "c2", "sp", "ch"];
  private static readonly OVERLAY_HAT_VELOCITY = 64;

  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const params = input.clip.params;
    const hats = ExpandHelpers.strParam(params, "hats", "");
    const ghost = Math.max(0, Math.min(1, ExpandHelpers.numParam(params, "ghost", 0)));
    const feel = GroovePerformer.feelName({ params, songFeel: input.songFeel, role: input.role });
    const fill = DrumFillBuilder.plan(params, input.bars, input.barTicks, feel);
    const velocity = ExpandHelpers.writtenVelocity(params, false, null);
    const hits: DrumHit[] = [];

    for (let bar = 0; bar < input.bars; bar += 1) {
      const fillStart = fill !== null && fill.bars.has(bar) ? input.barTicks - fill.size : null;

      const written = [
        ...DrumClipExpander.patternHits(input, input.clip.pattern ?? "", bar, false, diagnostics),
        ...(hats === "" ? [] : DrumClipExpander.patternHits(input, hats, bar, true, diagnostics)),
      ].filter((hit) => fillStart === null || hit.offsetInBar < fillStart);

      hits.push(...written);

      if (fill === null || fillStart === null) {
        const occupied = new Set(written.filter((hit) => hit.lane === "k" || hit.lane.startsWith("s")).map((hit) => Math.round(hit.offsetInBar / SIXTEENTH_TICKS)));

        hits.push(...DrumGhostNotes.forBar({ bar, amount: ghost, barTicks: input.barTicks, velocity, namespace: input.namespace, occupied }));
        continue;
      }

      const filled = DrumFillBuilder.hits(fill, { bar, barTicks: input.barTicks, velocity, namespace: input.namespace });

      hits.push(...filled.hits, ...(filled.crash === null ? [] : [filled.crash]));
    }

    const notes = DrumClipExpander.perform(input, hits);

    return {
      notes: DrumNoteShaper.choke(notes.notes),
      controls: [],
      diagnostics,
      closingVoicing: input.previousVoicing,
      eventIdNext: notes.eventIdNext,
      usesGenerator: true,
    };
  }

  private static patternHits(input: ClipExpandInput, pattern: string, bar: number, overlay: boolean, diagnostics: ScoreDiagnostic[]): DrumHit[]
  {
    const params = input.clip.params;
    const parsed = MiniNotation.parse(pattern, { barIndex: bar });

    if (bar === 0) {
      DrumClipExpander.reportPattern(input, parsed.bars.length, parsed.errors, diagnostics);
    }

    const steps = parsed.bars.length === 0 ? [] : parsed.bars[bar % parsed.bars.length]?.steps ?? [];
    const hits: DrumHit[] = [];

    for (const step of steps) {
      if (step.token === "." || step.token === "-") {
        continue;
      }

      const lane = DrumClipExpander.laneOf(step.token, overlay);
      const offsetInBar = Math.round(step.offset * input.barTicks);
      const key = DeterministicRandom.gridKey(input.namespace, overlay ? `hats:${lane}` : lane, Math.round((bar * input.barTicks + offsetInBar) / 10));

      if (DRUM_LANES[lane] === undefined) {
        if (bar === 0) {
          diagnostics.push({
            line: input.clip.line,
            column: 1,
            code: "impossible-reference",
            message: `Unknown drum lane \`${step.token}\`.`,
            hint: `Drum lanes are ${Object.keys(DRUM_LANES).join(" ")}; use \`.\` for rests.`,
          });
        }

        continue;
      }

      if (!ExpandHelpers.chanceKeep(key, step.chance, ExpandHelpers.densityOf(params))) {
        continue;
      }

      const softHat = overlay && DrumClipExpander.HAT_LANES.includes(lane);
      const written = ExpandHelpers.writtenVelocity(params, step.accent, softHat ? DrumClipExpander.OVERLAY_HAT_VELOCITY : null);

      hits.push({
        lane,
        bar,
        offsetInBar,
        velocity: lane === "s:ghost" ? Math.max(1, Math.round(written * GHOST_VELOCITY_SCALE)) : written,
        key,
        ornament: step.ornament,
      });
    }

    return hits;
  }

  private static laneOf(token: string, overlay: boolean): string
  {
    const named = DrumClipExpander.HAT_LANES.includes(token) || DrumClipExpander.CYMBAL_LANES.includes(token);

    return overlay && !named ? "h" : token;
  }

  private static reportPattern(input: ClipExpandInput, bars: number, errors: ReadonlyArray<{ message: string; hint: string }>, diagnostics: ScoreDiagnostic[]): void
  {
    if (bars > input.bars) {
      diagnostics.push({
        line: input.clip.line,
        column: 1,
        code: "pattern-too-long",
        message: `Pattern is longer than its section (${bars} bars for ${input.bars}).`,
        hint: "Shorten the pattern with fewer `|` segments; a shorter pattern loops instead.",
      });
    }

    for (const problem of errors) {
      diagnostics.push({ line: input.clip.line, column: 1, code: "syntax", message: problem.message, hint: problem.hint });
    }
  }

  private static perform(input: ClipExpandInput, hits: readonly DrumHit[]): { notes: NoteEvent[]; eventIdNext: number }
  {
    const notes: NoteEvent[] = [];
    const ordered = [...hits].sort((a, b) => a.bar - b.bar || a.offsetInBar - b.offsetInBar);
    let eventId = input.eventIdStart;

    for (const [index, hit] of ordered.entries()) {
      const spec = DRUM_LANES[hit.lane];

      if (spec === undefined || input.eventBudget.remaining <= 0) {
        continue;
      }

      const written = input.startTick + hit.bar * input.barTicks + hit.offsetInBar;
      const placement = GroovePerformer.placement(input, { bar: hit.bar, offsetInBar: hit.offsetInBar, strikeKey: hit.key, noteKey: hit.key, velocity: hit.velocity, lane: spec.groove });
      const swing = ExpandHelpers.swingOffset(hit.bar * input.barTicks + hit.offsetInBar, input.barTicks, input.meterNum, GroovePerformer.swing(input), false);
      const onset = Math.max(input.startTick, written + GroovePerformer.timing(placement) + swing);
      const velocity = DrumNoteShaper.velocity(GroovePerformer.velocity(placement));
      const source = ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, index);
      const strokes = [...DrumClipExpander.graces(input, hit, onset, velocity), { onset, velocity }];

      for (const stroke of strokes) {
        notes.push({
          kind: "note",
          id: `e${eventId}`,
          midi: spec.gm,
          onsetTick: stroke.onset,
          durationTicks: DrumNoteShaper.ringTicks(hit.lane),
          velocity: stroke.velocity,
          articulation: null,
          glide: false,
          source,
          randomKey: DeterministicRandom.noteKey(input.namespace, stroke.onset, spec.gm, 0),
          drumLane: hit.lane,
        });

        ExpandHelpers.spendBudget(input.eventBudget, 1);
        eventId += 1;
      }
    }

    return { notes, eventIdNext: eventId };
  }

  private static graces(input: ClipExpandInput, hit: DrumHit, onset: number, velocity: number): Array<{ onset: number; velocity: number }>
  {
    if (hit.ornament === null) {
      return [];
    }

    const ticksPerMs = (input.tempo / 60_000) * 960;

    return DRUM_GRACES[hit.ornament]
      .map((grace, index) => {
        const ms = grace.minMs + (grace.maxMs - grace.minMs) * DeterministicRandom.valueForKey(`${hit.key}:grace:${index}`);

        return { onset: Math.round(onset - ms * ticksPerMs), velocity: Math.max(1, Math.round(velocity * grace.velocityScale)) };
      })
      .filter((grace) => grace.onset >= input.startTick);
  }
}
