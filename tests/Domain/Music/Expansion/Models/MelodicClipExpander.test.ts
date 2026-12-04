import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

function articulations(role: string, clip: string): Array<string | null>
{
  const text = ["song tempo=120 key=C:major meter=4/4 seed=1 gen=1", "form A:1", "chords A: I", `track t sound=synth/saw-lead role=${role}`, `t A ${clip}`].join("\n");
  const performed = ExpansionEngine.expand(ScoreParser.parse({ text }));

  expect(performed.diagnostics).toEqual([]);

  return performed.events.filter((event): event is NoteEvent => event.kind === "note").map((note) => note.articulation);
}

describe("MelodicClipExpander articulation", () => {
  it("phrases lead and bass lines: held notes tenuto, repeated short notes staccato", () => {
    const line = `melody "1 - 2 . 3 3 3 5"`;

    expect(articulations("lead", line)).toEqual(["tenuto", null, "staccato", "staccato", null, null]);
    expect(articulations("bass", line)).toEqual(["tenuto", null, "staccato", "staccato", null, null]);
  });

  it("leaves other roles and `phrasing=off` unarticulated, and `phrasing=auto` opts in", () => {
    expect(articulations("pad", `melody "1 - 2 . 3 3 3 5"`)).toEqual([null, null, null, null, null, null]);
    expect(articulations("lead", `melody phrasing=off "1 - 2 . 3 3 3 5"`)).toEqual([null, null, null, null, null, null]);
    expect(articulations("pad", `melody phrasing=auto "1 - 2 ."`)).toEqual(["tenuto", null]);
  });

  it("lets the score's marks win: ~ slurs into the next note, ^ _ ! name it", () => {
    expect(articulations("lead", `melody "1~ 2 3^ 4_ 5! 6 . ."`)).toEqual([null, "legato", "staccato", "tenuto", "accent", null]);
  });
});
