import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { InspectorSongFacts, InspectorTrackFacts } from "../Types/InspectorFacts";

export class InspectorFacts
{
  static song(score: Score): InspectorSongFacts
  {
    const bars = score.form.reduce((total, entry) => total + entry.bars, 0);
    const beats = bars * score.header.meterNum * (4 / Math.max(1, score.header.meterDen));

    return {
      tempo: score.header.tempo,
      key: `${score.header.keyTonic} ${score.header.keyMode}`,
      meter: `${score.header.meterNum}/${score.header.meterDen}`,
      bars,
      seconds: score.header.tempo > 0 ? Math.round((beats * 60) / score.header.tempo) : 0,
      parts: score.form.length,
      tracks: score.tracks.length,
    };
  }

  static track(score: Score, track: string): InspectorTrackFacts
  {
    const own = new Set(score.clips.filter((clip) => clip.track === track).map((clip) => clip.section));
    const order = [...new Set(score.form.map((entry) => entry.section))];
    const mix = score.mix.find((entry) => entry.track === track)?.params ?? {};
    const level = mix["level"];
    const pan = mix["pan"];

    return {
      sections: order.filter((section) => own.has(section)),
      sectionCount: order.length,
      effects: (score.effects.find((chain) => chain.target === track)?.slots ?? []).map((slot) => ({ kind: slot.kind, bypass: slot.bypass })),
      level: typeof level === "number" ? level : null,
      pan: typeof pan === "number" ? pan : null,
    };
  }
}
