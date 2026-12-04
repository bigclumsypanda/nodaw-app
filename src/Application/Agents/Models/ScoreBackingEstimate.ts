import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

import { LISTEN_VOCAL_FOLLOW } from "../Config/ListenVocalFollowConfig";
import { SectionBackingLevels } from "./SectionBackingLevels";

export class ScoreBackingEstimate
{
  static sections(
    sections: readonly { readonly start: number; readonly end: number; readonly bars: number }[],
    plan: RenderPlan,
    activity: ReadonlyMap<string, readonly { readonly fromFrame: number; readonly toFrame: number; readonly weight: number }[]>,
    voices: ReadonlySet<string>,
    mix: readonly AutoMixDecision[],
  ): { readonly db: number; readonly onsets: number }[]
  {
    const power = sections.map(() => 0);
    const onsets = sections.map(() => 0);

    for (const track of plan.tracks) {
      if (voices.has(track.id)) {
        continue;
      }

      const notes = activity.get(track.id) ?? [];
      const decision = mix.find((entry) => entry.track === track.id);
      const level = (decision?.stemLufs ?? LISTEN_VOCAL_FOLLOW.unmeasuredLufs) + track.gainDb;

      const density = sections.map((section) => {
        const from = section.start * PLAN_SAMPLE_RATE;
        const to = section.end * PLAN_SAMPLE_RATE;

        return notes.reduce((sum, note) => sum + note.weight * Math.max(0, Math.min(to, note.toFrame) - Math.max(from, note.fromFrame)), 0) / Math.max(1, to - from);
      });

      const busiest = Math.max(...density, 0);

      for (const [index, section] of sections.entries()) {
        power[index] = (power[index] ?? 0) + (busiest > 0 ? 10 ** (level / 10) * ((density[index] ?? 0) / busiest) : 0);
        onsets[index] = (onsets[index] ?? 0) + notes.filter((note) => note.fromFrame >= section.start * PLAN_SAMPLE_RATE && note.fromFrame < section.end * PLAN_SAMPLE_RATE).length;
      }
    }

    return SectionBackingLevels.relative(power.map((value, index) => ({
      lufs: 10 * Math.log10(Math.max(value, 1e-9)),
      onsetsPerBar: Math.round(((onsets[index] ?? 0) / Math.max(1, sections[index]?.bars ?? 1)) * 10) / 10,
    })));
  }
}
