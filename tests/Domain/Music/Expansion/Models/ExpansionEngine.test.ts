import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { FreezeHelper } from "@/Domain/Music/Expansion/Models/FreezeHelper";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { BATTLE_SCORE, EXAMPLE_SCORE, KEYCHANGE_SCORE, SPEC_EXAMPLE_SCORE } from "@test/ScoreFixtures";

function expand(text: string): PerformedScore
{
  return ExpansionEngine.expand(ScoreParser.parse({ text }));
}

function noteEvents(score: PerformedScore): NoteEvent[]
{
  return score.events.filter((e): e is NoteEvent => e.kind === "note");
}

function noteSummary(score: PerformedScore): Array<[number, number, number, number]>
{
  return noteEvents(score).map((e) => [e.onsetTick, e.midi, e.durationTicks, e.velocity]);
}

describe("ExpansionEngine", () => {
  it("expands the reference example deterministically with active macros", () => {
    const first = expand(EXAMPLE_SCORE);
    const second = expand(EXAMPLE_SCORE);

    expect(first.diagnostics).toEqual([]);
    expect(first.events.length).toBeGreaterThan(50);
    expect(first.markers).toHaveLength(6);

    expect(first.macros).toEqual([
      { track: "pad", name: "brightness", target: "sound.cutoff", active: true },
      { track: "drums", name: "energy", target: "gen.density", active: true },
    ]);

    expect(noteSummary(first)).toEqual(noteSummary(second));
    expect(first).toEqual(second);
  });

  it("expands the verbatim spec example like the canonical fixture", () => {
    const spec = expand(SPEC_EXAMPLE_SCORE);
    const canonical = expand(EXAMPLE_SCORE);

    expect(spec.diagnostics).toEqual([]);
    expect(noteSummary(spec)).toEqual(noteSummary(canonical));
    expect(spec).toEqual(expand(SPEC_EXAMPLE_SCORE));
  });

  it.each([
    ["example", EXAMPLE_SCORE],
    ["battle", BATTLE_SCORE],
    ["keychange", KEYCHANGE_SCORE],
  ])("expands the %s fixture deterministically with zero diagnostics", (_name, text) => {
    const first = expand(text);

    expect(first.diagnostics).toEqual([]);
    expect(first.events.length).toBeGreaterThan(0);
    expect(first).toEqual(expand(text));
  });

  it("keeps occurrence overrides independent while templates reach the rest", () => {
    const base = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:2 A:2\nchords A: I | V\ntrack lead sound=x role=lead\nlead A melody "1 2 3 4"\nlead A#2 melody "5 5 5 5"\n';
    const first = expand(base);
    const pitches = (occurrence: number): number[] => noteEvents(first).filter((e) => e.source.occurrence === occurrence).map((e) => e.midi);

    expect(pitches(1)).toContain(60);
    expect(new Set(pitches(2))).toEqual(new Set([67]));

    const edited = expand(base.replace('"1 2 3 4"', '"1 1 1 1"'));
    const editedPitches = (occurrence: number): number[] => noteEvents(edited).filter((e) => e.source.occurrence === occurrence).map((e) => e.midi);

    expect(new Set(editedPitches(1))).toEqual(new Set([60]));
    expect(new Set(editedPitches(2))).toEqual(new Set([67]));
  });

  it("keeps random streams stable across form reorder", () => {
    const head =
      'song tempo=120 key=C:major meter=4/4 seed=3 gen=1\nchords A: I\nchords B: V\ntrack drums sound=x role=drums\ntrack lead sound=x role=lead\nlead A melody "1 2"\nlead B melody "5 6"\ndrums A drums "k? s? h? c?" humanize=0.5\n';

    const normal = expand(`${head}form A:2 B:2\n`);
    const reordered = expand(`${head}form B:2 A:2\n`);

    const relative = (score: PerformedScore): Array<[number, number, number]> => {
      const marker = score.markers.find((m) => m.section === "A" && m.occurrence === 1);
      const start = marker?.startTick ?? 0;

      return noteEvents(score)
        .filter((e) => e.source.track === "drums" && e.source.section === "A")
        .map((e) => [e.onsetTick - start, e.midi, e.velocity]);
    };

    expect(relative(normal)).toEqual(relative(reordered));
  });

  it("keeps other notes keys when appending or retuning one note", () => {
    const head = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack lead sound=x role=lead\n";
    const base = expand(`${head}lead A notes "c4:1/4:v80 d4:1/4:v80 e4:1/4:v80"\n`);
    const appended = expand(`${head}lead A notes "c4:1/4:v80 d4:1/4:v80 e4:1/4:v80 g4:1/4:v90"\n`);
    const retuned = expand(`${head}lead A notes "c4:1/4:v80 f4:1/4:v80 e4:1/4:v80"\n`);
    const keysOf = (score: PerformedScore): string[] => noteEvents(score).map((e) => e.randomKey);

    expect(keysOf(appended).slice(0, 3)).toEqual(keysOf(base));
    expect([keysOf(retuned)[0], keysOf(retuned)[2]]).toEqual([keysOf(base)[0], keysOf(base)[2]]);
  });

  it("chains voice leading until voicing=reset stops it", () => {
    const head = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1 B:1\ntrack pad sound=x role=pad\n";
    const barB = (score: PerformedScore): number[] => noteEvents(score).filter((e) => e.source.section === "B").map((e) => e.midi);
    const before = expand(`${head}chords A: I\nchords B: V\npad A chord "1"\npad B chord "1"\n`);
    const after = expand(`${head}chords A: IV\nchords B: V\npad A chord "1"\npad B chord "1"\n`);
    const resetBefore = expand(`${head}chords A: I\nchords B: V\npad A chord "1"\npad B chord "1" voicing=reset\n`);
    const resetAfter = expand(`${head}chords A: IV\nchords B: V\npad A chord "1"\npad B chord "1" voicing=reset\n`);

    expect(barB(before)).not.toEqual(barB(after));
    expect(barB(resetBefore)).toEqual(barB(resetAfter));
  });

  it("reports cycles, overlong patterns, missing harmony and unknown tracks", () => {
    const score = expand(
      'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:9\nchords A: I\ntrack a sound=x role=pad\ntrack b sound=x role=pad\na A @b@A\nb A @a@A\ntrack lead sound=x role=lead\nlead A melody "1"\nghost A melody "1"\n',
    );

    expect(score.diagnostics.some((d) => d.code === "ref-cycle")).toBe(true);
    expect(score.diagnostics.some((d) => d.code === "unknown-track")).toBe(true);

    const overlong = expand('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack lead sound=x role=lead\nlead A melody "1 | 2 | 3"\n');

    expect(overlong.diagnostics.some((d) => d.code === "pattern-too-long")).toBe(true);

    const noHarmony = expand('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack lead sound=x role=lead\nlead A melody "c1 c2"\n');

    expect(noHarmony.diagnostics.some((d) => d.code === "unknown-section" || d.code === "impossible-reference")).toBe(true);
  });

  it("caps runaway expansions with a diagnostic", () => {
    const score = expand(`song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:200\nchords A: I\ntrack drums sound=x role=drums\ndrums A drums "${"k*64 ".repeat(8).trim()}"\n`);

    expect(score.diagnostics.some((d) => d.code === "limit-exceeded")).toBe(true);
    expect(score.events.length).toBeLessThanOrEqual(100_000);
  });

  it("refuses a billion-bar form without allocating", () => {
    const started = Date.now();
    const score = expand('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1000000000\nchords A: I\ntrack lead sound=x role=lead\nlead A melody "1 2 3 4"\n');
    const ms = Date.now() - started;

    expect(score.diagnostics.some((d) => d.code === "limit-exceeded")).toBe(true);
    expect(score.events).toEqual([]);
    expect(ms).toBeLessThan(1000);
  });

  it("refuses a 300-track wall of patterns without expanding", () => {
    let text = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:3000\nchords A: I\n";

    for (let i = 0; i < 300; i += 1) {
      text += `track t${i} sound=x role=lead\nt${i} A melody "1*64 2*64 3*64 4*64"\n`;
    }

    const started = Date.now();
    const score = expand(text);
    const ms = Date.now() - started;

    expect(score.diagnostics.some((d) => d.code === "limit-exceeded")).toBe(true);
    expect(score.events).toEqual([]);
    expect(ms).toBeLessThan(1000);
  });

  it("refuses thousands of form entries without expanding", () => {
    const started = Date.now();
    const score = expand(`song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform ${"A:1000 ".repeat(3000).trim()}\nchords A: I\ntrack lead sound=x role=lead\nlead A melody "1 2 3 4"\n`);
    const ms = Date.now() - started;

    expect(score.diagnostics.some((d) => d.code === "limit-exceeded")).toBe(true);
    expect(score.events).toEqual([]);
    expect(ms).toBeLessThan(1000);
  });

  it("stops a single dense clip at the event budget", () => {
    const started = Date.now();
    const score = expand(`song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1000\nchords A: I\ntrack lead sound=x role=lead\nlead A melody "${"1*64 ".repeat(8).trim()}"\n`);
    const ms = Date.now() - started;

    expect(score.diagnostics.some((d) => d.code === "limit-exceeded")).toBe(true);
    expect(score.events.length).toBeLessThanOrEqual(100_000);
    expect(score.events.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(5000);
  });

  it("freezes a generated clip into identical performed events", () => {
    const head = "song tempo=120 key=C:major meter=4/4 seed=5 gen=1\nform A:2\nchords A: I | V\ntrack keys sound=x role=keys\n";
    const generated = expand(`${head}keys A arp rate=1/16 direction=up range=1\n`);
    const arpEvents = noteEvents(generated);
    expect(arpEvents.length).toBeGreaterThan(0);

    const frozen = FreezeHelper.freeze({ track: "keys", section: "A", occurrence: null, variant: null, events: arpEvents, provenance: "arp up 1/16 seed=5 gen=1", barTicks: 3840 });
    expect(frozen).toContain('notes performed "');

    const replayed = expand(`${head}${frozen}`);
    const replayedNotes = noteEvents(replayed);

    expect(replayedNotes.map((e) => [e.onsetTick, e.midi, e.durationTicks, e.velocity])).toEqual(arpEvents.map((e) => [e.onsetTick, e.midi, e.durationTicks, e.velocity]));
  });

  it("gives notes their recorded technique from the note, else the clip, and freezes it per note", () => {
    const head = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack strings sound=x role=pad\n";
    const score = expand(`${head}strings A notes articulation=spiccato "C4:1/4:pizzicato:accent D4:1/4 E4:1/4:wobble"\n`);
    const notes = noteEvents(score);

    expect(notes.map((note) => [note.technique, note.articulation])).toEqual([["pizzicato", "accent"], ["spiccato", null], ["spiccato", "wobble"]]);
    expect(score.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(["Unknown articulation `wobble`; the note plays without it."]);
    expect(FreezeHelper.serialize(notes.slice(0, 2), 3840)).toBe("C4@0:1/4:v78:accent:pizzicato D4@1/4:1/4:v88:spiccato");
  });

  it("reports a clip articulation outside the vocabulary", () => {
    const score = expand('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack pad sound=x role=pad\npad A chord articulation=pizz "1"\n');

    expect(score.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(["Unknown articulation `pizz`; the instrument plays its default."]);
  });

  it("places notes at absolute offsets and keeps simultaneous groups together", () => {
    const score = expand('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack lead sound=x role=lead\nlead A notes "C4+E4:1/4:v80 D4@1/2:1/4:v90 F4@1/2:1/4:v90"\n');

    expect(noteSummary(score)).toEqual([
      [0, 60, 960, 80],
      [0, 64, 960, 80],
      [1920, 62, 960, 90],
      [1920, 65, 960, 90],
    ]);
  });

  it("repeats a short notes clip over its section and cuts the last pass", () => {
    const text = (params: string): string => `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:3\ntrack lead sound=x role=lead\nlead A notes "C4:1/2:v80 D4:1/1:v80"${params}\n`;
    const onsets = (score: PerformedScore): Array<[number, number, number]> => noteEvents(score).map((e) => [e.onsetTick, e.midi, e.durationTicks]);

    expect(onsets(expand(text("")))).toEqual([
      [0, 60, 1920],
      [1920, 62, 3840],
      [7680, 60, 1920],
      [9600, 62, 1920],
    ]);

    expect(onsets(expand(text(" repeat=off")))).toEqual([[0, 60, 1920], [1920, 62, 3840]]);
    expect(onsets(expand(text(" performed")))).toEqual([[0, 60, 1920], [1920, 62, 3840]]);
  });

  it("plays an occurrence clip on a track without a template only in that occurrence", () => {
    const score = expand('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1 A:1 A:1\ntrack lead sound=x role=lead\nlead A#3 notes "C4:1/4"\n');

    expect(score.diagnostics).toEqual([]);
    expect(noteEvents(score).map((e) => [e.source.occurrence, e.onsetTick])).toEqual([[3, 7680]]);
  });

  it("marks generator macros inactive on frozen-only tracks", () => {
    const score = expand('song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack keys sound=x role=keys\nkeys A notes performed "c4:1/4:v80"\nmacro keys.energy = gen.density\n');

    expect(score.macros).toEqual([{ track: "keys", name: "energy", target: "gen.density", active: false }]);
    expect(score.diagnostics.some((d) => d.code === "inactive-macro")).toBe(true);
  });

  it("marks plugin effect macros active only on a track whose chain is a plugin effect", () => {
    const header = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nplugin hall = org.nodaw.test.hall\n";
    const clip = 'keys A notes "c4:1/4"\nmacro keys.wet = chain.param:2\n';
    const withChain = expand(`${header}track keys sound=x role=keys chain=plugin/hall/room\n${clip}`);
    const without = expand(`${header}track keys sound=x role=keys\n${clip}`);

    expect(withChain.macros[0]?.active).toBe(true);
    expect(withChain.diagnostics.some((d) => d.code === "inactive-macro")).toBe(false);
    expect(without.macros[0]?.active).toBe(false);
  });

  it("marks effect macros active while the track's chain holds the effect", () => {
    const header = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack keys sound=x role=keys\nkeys A notes "c4:1/4"\nmacro keys.grit = fx.sat.drive range=0..18\n';
    const withEffect = expand(`${header}fx keys = eq 300:-2 | sat drive=6\n`);
    const without = expand(`${header}fx keys = eq 300:-2\n`);

    expect(withEffect.macros[0]?.active).toBe(true);
    expect(withEffect.diagnostics.some((d) => d.code === "inactive-macro")).toBe(false);
    expect(without.macros[0]?.active).toBe(false);
  });
});
