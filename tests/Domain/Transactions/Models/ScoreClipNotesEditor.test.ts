import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreClipNotesEditor } from "@/Domain/Transactions/Models/ScoreClipNotesEditor";
import type { ScoreNote } from "@/Domain/Transactions/Types/ScoreCommand";

const SCORE = [
  "song tempo=120 key=C:major meter=4/4 seed=3 gen=1",
  "form A:2",
  "chords A: I",
  "track keys sound=synth/e-piano role=keys",
  `keys A notes humanize=0.4 "C4:1/4:accent E4:1/4:marcato G4:1/4:mute B4:1/4:ghost | C5:1/2 E5:1/2"`,
].join("\n");

function performed(score: Score): NoteEvent[]
{
  return ExpansionEngine.expand(score).events.filter((event): event is NoteEvent => event.kind === "note");
}

function editedAsIs(score: Score, track = "keys"): Score
{
  const notes: ScoreNote[] = performed(score).filter((note) => note.source.track === track).map((note) => ({
    midi: note.midi,
    onsetTick: note.onsetTick,
    durationTicks: note.durationTicks,
    velocity: note.velocity,
    articulation: note.articulation,
  }));

  const result = ScoreClipNotesEditor.edit(score, { track, section: "A", occurrence: null, variant: null }, notes);

  expect(result.error).toBeUndefined();

  return result.score;
}

describe("ScoreClipNotesEditor", () => {
  it("round-trips articulated and humanized notes without compounding their velocity", () => {
    const original = ScoreParser.parse({ text: SCORE });
    const once = editedAsIs(original);
    const twice = editedAsIs(once);
    const velocities = (score: Score) => performed(score).map((note) => note.velocity);

    expect(velocities(once)).toEqual(velocities(original));
    expect(velocities(twice)).toEqual(velocities(original));
  });

  it("writes performed pitches without the octave and transposition that produced them", () => {
    const generated = ScoreParser.parse({ text: `${SCORE}\ntrack bass sound=synth/pluck-bass role=bass\nbass A line oct=-1 transpose=2 range=30..50 "c1 - c5 -"` });
    const hand = ScoreParser.parse({ text: SCORE.replace("keys A notes humanize=0.4", "keys A notes oct=-1 humanize=0.4") });
    const bass = (score: Score) => performed(score).filter((note) => note.source.track === "bass").map((note) => note.midi);
    const keys = (score: Score) => performed(score).filter((note) => note.source.track === "keys").map((note) => note.midi);

    expect(bass(editedAsIs(generated, "bass"))).toEqual(bass(generated));
    expect(keys(editedAsIs(hand))).toEqual(keys(hand));
  });
});
