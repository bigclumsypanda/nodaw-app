import { describe, expect, it } from "vitest";

import type { PlayingEffects } from "@/Application/Audio/Interfaces/PlayingEffects";
import { PlaybackSpectrumTap } from "@/Application/Audio/Models/PlaybackSpectrumTap";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { EngineSpectrumTap } from "@/Application/Ports/Interfaces/EngineSpectrumTap";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const SONG = `song tempo=120 key=C:aeolian meter=4/4 seed=1 gen=1
form A:2
chords A: i
track pad sound=synth/warm-pad role=pad
track bass sound=synth/sub-bass role=bass
pad A chord "1 - - -"
bass A line oct=-1 "1 . 1 ."
`;

function playing(extra: string): PlayingEffects
{
  const score = ScoreParser.parse({ text: `${SONG}${extra}` });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] });
}

describe("PlaybackSpectrumTap", () => {
  it("follows a track's effect slot to its insert in the plan playing, and stops when the effect is gone", async () => {
    const sent: Array<EngineSpectrumTap | null> = [];
    let current = playing("fx bass = eq 100:+3 | comp thr=-20\n");
    const tap = new PlaybackSpectrumTap({ playbackSetSpectrumTap: (target) => Promise.resolve(void sent.push(target)) });
    const bass = (): number => current.plan.tracks.findIndex((track) => track.id === "bass");
    const insertOf = (kind: string): number => current.plan.tracks[bass()]?.inserts.findIndex((insert) => insert.kind === kind) ?? -1;

    await tap.set({ track: "bass", slot: 0 });
    expect(sent).toEqual([]);
    await tap.follow(current);
    expect(sent).toEqual([{ track: bass(), insert: insertOf("peq") }]);

    await tap.follow(playing("fx bass = eq 100:+3 | comp thr=-20\nmix bass level=-1\n"));
    expect(sent).toHaveLength(1);
    current = playing("fx bass = sat drive=3 | eq 100:+3 | comp thr=-20\n");
    await tap.follow(current);
    await tap.set({ track: "bass", slot: 1 });
    expect(sent.slice(1)).toEqual([{ track: bass(), insert: insertOf("peq") }]);

    await tap.follow(playing(""));
    expect(sent.at(-1)).toBeNull();
  });
});
