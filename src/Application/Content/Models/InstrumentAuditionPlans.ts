import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ContentPackInstrument } from "@/Application/Ports/Interfaces/ContentPort";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { INSTRUMENT_AUDITION } from "../Config/InstrumentAuditionConfig";
import type { ContentLookup } from "../Interfaces/ContentLookup";
import { InstalledSoundId } from "./InstalledSoundId";

export class InstrumentAuditionPlans
{
  private static readonly NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  static of(instrument: ContentPackInstrument, content: ContentLookup): RenderPlan
  {
    const sound = InstalledSoundId.of(instrument);
    const text = InstrumentAuditionPlans.score(instrument, sound);
    const score = ScoreParser.parse({ text });

    if (score.diagnostics.length > 0) {
      throw new Error(score.diagnostics[0]?.message ?? "the audition does not parse");
    }

    const performed = ExpansionEngine.expand(score);
    const compiled = RenderPlanCompiler.compile({ score, performed, dependencies: [], content });
    const replaced = compiled.warnings.find((warning) => warning.kind === "soundSubstitution" || warning.kind === "pack");

    if (replaced !== undefined) {
      throw new Error(replaced.message);
    }

    return compiled.plan;
  }

  static milliseconds(plan: RenderPlan): number
  {
    return (plan.durationFrames / plan.sampleRate) * 1000 + INSTRUMENT_AUDITION.tailMs;
  }

  private static score(instrument: ContentPackInstrument, sound: string): string
  {
    const kit = instrument.drumMap !== undefined;
    const role = kit ? "drums" : (instrument.roles[0] ?? "keys");

    const header = [
      `song tempo=${INSTRUMENT_AUDITION.tempo} key=C:major meter=4/4 seed=1 gen=1 feel=off`,
      `form A:${INSTRUMENT_AUDITION.bars}`,
      "chords A: I | IV",
      `track audition sound=${sound} role=${role}`,
    ];

    if (kit) {
      return [...header, `audition A "${INSTRUMENT_AUDITION.groove.kick}" hats="${INSTRUMENT_AUDITION.groove.hats}" vel=${INSTRUMENT_AUDITION.velocity}`, ""].join("\n");
    }

    const root = InstrumentAuditionPlans.root(instrument, role);
    const notes = INSTRUMENT_AUDITION.phrase.map(([step, length]) => `${InstrumentAuditionPlans.name(root + step)}:${length}:v${INSTRUMENT_AUDITION.velocity}`);

    return [...header, `audition A notes repeat=off "${notes.join(" ")}"`, ""].join("\n");
  }

  private static root(instrument: ContentPackInstrument, role: string): number
  {
    const [low, high] = instrument.playableRange ?? (role === "bass" ? INSTRUMENT_AUDITION.bassRange : INSTRUMENT_AUDITION.defaultRange);
    const middle = (low + high) / 2 - INSTRUMENT_AUDITION.span / 2;
    const nearestC = Math.round(middle / 12) * 12;
    const highest = high - INSTRUMENT_AUDITION.span;

    if (nearestC > highest) {
      return Math.max(low, highest);
    }

    return Math.max(nearestC, low);
  }

  private static name(note: number): string
  {
    return `${InstrumentAuditionPlans.NOTE_NAMES[note % 12] ?? "C"}${Math.floor(note / 12) - 1}`;
  }
}
