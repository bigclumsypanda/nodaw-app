import { describe, expect, it } from "vitest";

import { OccurrencePlanner } from "@/Domain/Music/Expansion/Models/OccurrencePlanner";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScoreClipLocator } from "@/Domain/Transactions/Models/ScoreClipLocator";

const SCORE = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form A:4
chords A: i
track pad sound=synth/warm-pad role=pad
pad A chord voicing=close
pad A chord voicing=spread
`;

describe("ClipLines", () => {
  it("edits the clip line that plays when a section has two lines for one track", () => {
    const score = ScoreParser.parse({ text: SCORE });
    const entry = score.form[0]!;
    const playing = OccurrencePlanner.plan(score.clips, entry).planned[0]?.clip.params["voicing"];
    const located = ScoreClipLocator.locate(score, { track: "pad", section: "A", occurrence: null, variant: null });

    expect(playing).toBe("spread");
    expect("clip" in located ? located.clip?.params["voicing"] : null).toBe("spread");
  });
});
