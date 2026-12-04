import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import { StemWindows } from "@/Application/Audio/Models/StemWindows";
import { TakeEnergyWriter } from "@/Domain/Music/Takes/Models/TakeEnergyWriter";
import { TakeIntensity } from "@/Domain/Music/Takes/Models/TakeIntensity";
import type { TakeVocalStretch } from "@/Domain/Music/Takes/Types/TakeVocalStretch";

import { LISTEN_VOCAL_FOLLOW } from "../Config/ListenVocalFollowConfig";
import type { ListenFinding } from "../Interfaces/ListenFinding";
import type { ListenVocalFollowInput } from "../Interfaces/ListenVocalFollowInput";
import type { ListenVocalFollowRow } from "../Types/ListenVocalFollowRow";
import { ScoreBackingEstimate } from "./ScoreBackingEstimate";
import { SectionBackingLevels } from "./SectionBackingLevels";
import { SongVocalMap } from "./SongVocalMap";

export class ListenVocalFollow
{
  static findings(input: ListenVocalFollowInput): ListenFinding[]
  {
    const rows = ListenVocalFollow.sections(input);
    const findings: ListenFinding[] = [];

    for (const row of rows) {
      const { stretch } = row;

      if (stretch === null || stretch.energy.vocalDb === null) {
        continue;
      }

      const verdict = ListenVocalFollow.verdict(stretch, row.db, rows);

      if (verdict === null) {
        continue;
      }

      const top = stretch.energy.register === null ? "" : `, up to ${TakeEnergyWriter.pitch(stretch.energy.register.peak.pitch, stretch.key)}`;

      findings.push({
        id: `vocal-follow:${row.label}`,
        class: "observation",
        location: { fromFrame: Math.round(row.start * PLAN_SAMPLE_RATE), toFrame: Math.round(row.end * PLAN_SAMPLE_RATE), bar: row.from },
        evidence: `${row.label} (bars ${row.from}–${row.from + row.bars - 1}): voice ${stretch.energy.tier} (${
          TakeEnergyWriter.decibels(stretch.energy.vocalDb)
        } dB against its median sung bar${top}), backing ${TakeEnergyWriter.decibels(row.db)} dB against the song's median section, ${row.onsets} onsets/bar (${
          row.measured ? "the whole song's backing, every section rendered without the vocal tracks, independent of this listen's range" : "estimated from the score: no render here"
        }): ${verdict}`,
        confidence: (TakeIntensity.rank(stretch.energy.tier) >= 2 ? 0.6 : 0.5) - (row.measured ? 0 : 0.2),
      });
    }

    if (findings.length <= LISTEN_VOCAL_FOLLOW.shown) {
      return findings;
    }

    return [
      ...findings.slice(0, LISTEN_VOCAL_FOLLOW.shown),
      {
        id: "vocal-follow:more",
        class: "observation",
        location: findings[LISTEN_VOCAL_FOLLOW.shown]?.location ?? { fromFrame: 0, toFrame: 0, bar: null },
        evidence: `${findings.length - LISTEN_VOCAL_FOLLOW.shown} more sections where the arrangement does not follow the vocal: ${
          findings.slice(LISTEN_VOCAL_FOLLOW.shown).map((finding) => finding.id.slice("vocal-follow:".length)).join(", ")
        }`,
        confidence: 0.4,
      },
    ];
  }

  static sections(input: ListenVocalFollowInput): ListenVocalFollowRow[]
  {
    const { score, performed, plan, framesAt } = input;
    const vocals = SongVocalMap.tracks(score);
    const voices = vocals.map((track) => SongVocalMap.of({ score, performed, framesAt, track, takes: input.takes })).filter((entry) => entry !== null);

    if (voices.length === 0) {
      return [];
    }

    const bars = SongVocalMap.bars(performed, framesAt);

    const sections = [...new Set(bars.map((bar) => bar.section))].map((label) => {
      const own = bars.filter((bar) => bar.section === label);

      return { label, start: own[0]?.start ?? 0, end: own.at(-1)?.end ?? 0, bars: own.length, from: own[0]?.bar ?? 0 };
    });

    const backing = input.backing ?? null;
    const measured = backing !== null && sections.every((section) => backing.has(section.label));
    const voiceIds = new Set(vocals.map((track) => track.name));

    const estimate = (): { readonly db: number; readonly onsets: number }[] =>
      ScoreBackingEstimate.sections(sections, plan, StemWindows.withClips(StemWindows.activity(performed, framesAt), plan.tracks), voiceIds, input.mix);

    const arrangement = measured ? SectionBackingLevels.relative(sections.map((section) => backing.get(section.label) ?? { lufs: -70, onsetsPerBar: 0 })) : estimate();

    return sections.map((section, index) => ({
      ...section,
      stretch: ListenVocalFollow.loudest(voices.map((voice) => voice.map.sections.find((entry) => entry.label === section.label) ?? null)),
      db: arrangement[index]?.db ?? 0,
      onsets: arrangement[index]?.onsets ?? 0,
      measured,
    }));
  }

  private static loudest(stretches: readonly (TakeVocalStretch | null)[]): TakeVocalStretch | null
  {
    const sung = stretches.filter((stretch) => stretch !== null);
    const singing = sung.filter((stretch) => stretch.energy.vocalDb !== null);

    return (singing.length > 0 ? singing : sung).reduce<TakeVocalStretch | null>((best, stretch) => (best === null || stretch.energy.score > best.energy.score ? stretch : best), null);
  }

  private static verdict(stretch: TakeVocalStretch, db: number, others: readonly ListenVocalFollowRow[]): string | null
  {
    const rank = TakeIntensity.rank(stretch.energy.tier);
    const sung = others.filter((other): other is ListenVocalFollowRow & { readonly stretch: TakeVocalStretch } => other.stretch !== null && other.stretch.energy.vocalDb !== null);
    const calmer = sung.filter((other) => TakeIntensity.rank(other.stretch.energy.tier) < rank && other.db - db >= LISTEN_VOCAL_FOLLOW.gapDb);
    const louder = calmer.reduce<ListenVocalFollowRow | null>((best, other) => (best === null || other.db > best.db ? other : best), null);
    const contrast = `make this section clearly fuller from its first bar (density, register, drums, layers — or width and a low floor that leave the voice's register free), or thin out`;

    if (rank >= 2 && louder !== null) {
      return `under-arranged against ${ListenVocalFollow.compared(louder)}, whose backing is ${
        TakeEnergyWriter.decibels(louder.db - db)
      } dB louder under a calmer voice — aim for this backing at least as full as ${louder.label}'s, better ${LISTEN_VOCAL_FOLLOW.riseDb} dB over it: ${contrast} ${louder.label}`;
    }

    const flat = sung.filter((other) => TakeIntensity.rank(other.stretch.energy.tier) <= rank - 2 && db - other.db < LISTEN_VOCAL_FOLLOW.riseDb);
    const closest = flat.reduce<ListenVocalFollowRow | null>((best, other) => (best === null || other.db > best.db ? other : best), null);

    if (rank >= 2 && closest !== null) {
      return `too little contrast with ${ListenVocalFollow.compared(closest)}: a ${stretch.energy.tier} voice over a backing only ${
        TakeEnergyWriter.decibels(db - closest.db)
      } dB fuller than a calmer one's — aim for at least ${LISTEN_VOCAL_FOLLOW.riseDb} dB: ${contrast} ${closest.label}`;
    }

    if (rank === 3 && db <= LISTEN_VOCAL_FOLLOW.peakUnderDb) {
      return "under-arranged: the voice peaks here while the backing sits under the song's median section";
    }

    const intense = sung.filter((other) => TakeIntensity.rank(other.stretch.energy.tier) > rank && db - other.db >= LISTEN_VOCAL_FOLLOW.gapDb);

    if (rank === 0 && db >= LISTEN_VOCAL_FOLLOW.lowOverDb && intense.length > 0) {
      return `over-arranged: a calm voice over a louder backing than ${intense.map((other) => ListenVocalFollow.compared(other)).join(", ")}; thin this section out so the rise can land`;
    }

    return null;
  }

  private static compared(row: ListenVocalFollowRow): string
  {
    return `${row.label} (voice ${row.stretch?.energy.tier ?? "none"}, backing ${TakeEnergyWriter.decibels(row.db)} dB, ${row.onsets} onsets/bar)`;
  }
}
