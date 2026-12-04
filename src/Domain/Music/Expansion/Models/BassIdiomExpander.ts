import type { BassStep, BassStyle } from "../../Expansion/Types/BassIdiom";
import type { BarHarmony, ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { MidiPitch } from "../../Theory/Models/MidiPitch";
import { BASS_APPROACH, BASS_GHOST, BASS_ROOT_LOW, BASS_STYLES, SYNCOPATED_BASS } from "../Config/IdiomData";
import { DeterministicRandom } from "./DeterministicRandom";
import { ExpandHelpers } from "./ExpandHelpers";
import { IdiomPerformer } from "./IdiomPerformer";

export class BassIdiomExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const style = BassIdiomExpander.style(input, diagnostics);
    const tuning = IdiomPerformer.tuning(input, "bass", diagnostics);
    const low = tuning[0] ?? BASS_ROOT_LOW;
    const approach = IdiomPerformer.unit(input, "approach", BASS_APPROACH[style]);
    const ghost = IdiomPerformer.unit(input, "ghost", BASS_GHOST.chance);
    const slide = IdiomPerformer.unit(input, "slide", 0);
    let eventId = input.eventIdStart;

    for (let bar = 0; bar < input.bars && input.eventBudget.remaining > 0; bar += 1) {
      const harmony = input.harmonies[bar];
      const root = BassIdiomExpander.root(harmony, low);

      if (root === null) {
        continue;
      }

      const namespace = ExpandHelpers.fillNamespace(input.namespace, input.fillEvery, bar);
      const steps = BassIdiomExpander.steps(input, style, harmony, root);
      const next = bar + 1 < input.bars ? BassIdiomExpander.root(input.harmonies[bar + 1], low) : null;
      const changed = bar > 0 && BassIdiomExpander.root(input.harmonies[bar - 1], low) !== root;

      steps.forEach((step, index) => {
        const offsetInBar = Math.round(step.offset * input.barTicks);
        const key = DeterministicRandom.gridKey(namespace, "bass", Math.round((bar * input.barTicks + offsetInBar) / 10));
        const last = index === steps.length - 1;
        const approaches = last && next !== null && next !== root && DeterministicRandom.valueForKey(`${key}:approach`) < approach;
        const dead = step.dead || (!step.accent && index % 2 === 1 && !approaches && DeterministicRandom.valueForKey(`${key}:ghost`) < ghost);
        const slides = index === 0 && changed && DeterministicRandom.valueForKey(`${key}:slide`) < slide;
        const pitch = approaches && next !== null ? BassIdiomExpander.approachTo(next, step.pitch, low) : step.pitch;
        const strike = IdiomPerformer.strike(input, bar, offsetInBar, key, ExpandHelpers.writtenVelocity(input.clip.params, step.accent, null));

        notes.push(IdiomPerformer.note(input, {
          id: eventId,
          midi: BassIdiomExpander.inRange(ExpandHelpers.shiftPitch(input.clip.params, pitch), low),
          onset: strike.onset,
          duration: step.length * input.barTicks,
          velocity: strike.velocity * (dead ? BASS_GHOST.velocity : 1),
          articulation: dead ? "mute" : null,
          stepIndex: bar * 32 + index,
          namespace,
          ...(slides ? { technique: "slide" } : {}),
        }));

        ExpandHelpers.spendBudget(input.eventBudget, 1);
        eventId += 1;
      });
    }

    return { notes, controls: [], diagnostics, closingVoicing: input.previousVoicing, eventIdNext: eventId, usesGenerator: true };
  }

  private static steps(input: ClipExpandInput, style: BassStyle, harmony: BarHarmony | undefined, root: number): BassStep[]
  {
    const beats = Math.max(1, input.meterNum);

    if (style === "walking") {
      const line = BassIdiomExpander.walk(harmony, root, beats);

      return line.map((pitch, beat) => ({ offset: beat / beats, length: 1 / beats, pitch, accent: beat === 0, dead: false }));
    }

    if (style === "syncopated") {
      const grid = beats * 4;
      const figure = SYNCOPATED_BASS.filter((step) => step.step < grid);

      return figure.map((step, index) => {
        const end = figure[index + 1]?.step ?? grid;
        const pitch = { root, octave: root + 12, fifth: root + 7, dead: root }[step.note];

        return { offset: step.step / grid, length: (end - step.step) / grid, pitch, accent: step.accent, dead: step.note === "dead" };
      });
    }

    const eighths = beats * 2;

    return Array.from({ length: eighths }, (_, index) => ({
      offset: index / eighths,
      length: 1 / eighths,
      pitch: style === "octave" && index % 2 === 1 ? root + 12 : root,
      accent: index === 0,
      dead: false,
    }));
  }

  private static walk(harmony: BarHarmony | undefined, root: number, beats: number): number[]
  {
    const rootPc = MidiPitch.pc(root);
    const above = [...new Set((harmony?.composition?.tones ?? []).map((tone) => MidiPitch.pc(tone - rootPc)))].filter((interval) => interval !== 0).sort((a, b) => a - b);
    const tones = above.length === 0 ? [7] : above;

    return Array.from({ length: beats }, (_, beat) => (beat === 0 ? root : root + (tones[(beat - 1) % tones.length] ?? 7)));
  }

  private static approachTo(next: number, from: number, low: number): number
  {
    const below = next - 1;

    return next >= from && below >= low ? below : next + 1;
  }

  private static root(harmony: BarHarmony | undefined, low: number): number | null
  {
    const chord = harmony === undefined || harmony.noChord ? null : harmony.chord;

    if (chord === null) {
      return null;
    }

    return low + MidiPitch.pc((chord.bassPc ?? chord.rootPc) - low);
  }

  private static inRange(midi: number, low: number): number
  {
    let out = midi;

    while (out < low) {
      out += 12;
    }

    return out;
  }

  private static style(input: ClipExpandInput, diagnostics: ScoreDiagnostic[]): BassStyle
  {
    const raw = ExpandHelpers.strParam(input.clip.params, "style", "root8");

    if ((BASS_STYLES as readonly string[]).includes(raw)) {
      return raw as BassStyle;
    }

    diagnostics.push({
      line: input.clip.line,
      column: 1,
      code: "syntax",
      message: `Unknown bass style \`${raw}\`; the clip plays \`root8\`.`,
      hint: `Use style=${BASS_STYLES.join("|")}, or write the line as a pattern without style=.`,
    });

    return "root8";
  }
}
