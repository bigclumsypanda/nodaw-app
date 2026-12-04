import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { SCORE_LIMITS } from "@/Domain/Music/Score/Config/ScoreLimits";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { MixIntentResolver } from "@/Domain/Transactions/Models/MixIntentResolver";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import type { ScoreCommand, ScoreNote } from "@/Domain/Transactions/Types/ScoreCommand";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const DENSE_SCORE = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:64
track hats sound=drum/kit-trap role=drums
hats A drums "k . . . s . . ."
mix hats level=0
`;

function denseNotes(count: number): readonly ScoreNote[]
{
  return Array.from({ length: count }, (_unused, index) => ({
    midi: 42,
    onsetTick: index * 240,
    durationTicks: 120,
    velocity: 90,
  }));
}

function apply(commands: readonly ScoreCommand[]): { ok: boolean; text: string }
{
  const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, commands);

  return { ok: result.ok, text: result.ok ? result.text : EXAMPLE_SCORE };
}

describe("ScoreTransactionEngine", () => {
  it("rewrites an existing macro in place, so its control keeps its position", () => {
    const { text } = apply([{ kind: "setMacro", track: "pad", name: "brightness", target: "sound.cutoff", range: "0.2..0.9", curve: "exp", defaultValue: "0.7" }]);
    const macros = text.split("\n").filter((line) => line.startsWith("macro "));

    expect(macros).toEqual(["macro pad.brightness = sound.cutoff range=0.2..0.9 curve=exp default=0.7", "macro drums.energy = gen.density range=0.3..1 default=0.6"]);
  });

  it("takes a macro named again in another case as the same control, keeping the name its lanes follow", () => {
    const { text } = apply([{ kind: "setMacro", track: "pad", name: "Brightness", target: "sound.cutoff", range: "0.1..0.8" }]);
    const macros = text.split("\n").filter((line) => line.startsWith("macro pad."));

    expect(macros).toEqual(["macro pad.brightness = sound.cutoff range=0.1..0.8"]);
  });

  it("applies a whole batch in order as one result", () => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [
      { kind: "insertFormEntry", index: 6, section: "outro", variant: null, bars: 4 },
      { kind: "setChords", section: "A", variant: null, symbols: ["i7", "V7"] },
      { kind: "setMix", track: "pad", params: { level: -3 } },
      { kind: "setMaster", params: { loudness: "-14" } },
    ]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.text).toContain("form intro:4 A:8 B:8 A:8 B/calm:8 outro:4 outro:4");
      expect(result.text).toContain("chords A: i7 | V7");
      expect(result.text).toContain("pad level=-3");
      expect(result.text).toContain("master target=streaming loudness=-14");
    }
  });

  it("refuses a failing batch and reports where it stopped without committing anything", () => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [
      { kind: "setTrack", track: "lead", sound: "sfz/vcsl/oboe" },
      { kind: "setClip", address: { track: "lead", section: "ZZ", occurrence: null, variant: null }, patch: { pattern: "1" } },
    ]);

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.failedIndex).toBe(1);
      expect(result.appliedCount).toBe(1);
      expect(result.error).toContain("Command 1");
      expect(result.error).toContain("ZZ");
    }
  });

  it("edits templates, creates occurrence overrides and variant copies", () => {
    const template = apply([{ kind: "setClip", address: { track: "lead", section: "B", occurrence: null, variant: null }, patch: { pattern: "1 1 | 1 1" } }]);
    expect(template.ok).toBe(true);
    expect(template.text).toContain('lead B melody "1 1 | 1 1"');

    const override = apply([{ kind: "setClip", address: { track: "pad", section: "A", occurrence: 1, variant: null }, patch: { pattern: "1 - - -" } }]);
    expect(override.ok).toBe(true);
    expect(override.text).toContain("pad A#1 chord");
    expect(override.text).toContain("pad A chord voicing=spread");

    const variant = apply([{ kind: "setClip", address: { track: "pad", section: "B", occurrence: null, variant: "calm" }, patch: { pattern: "1 - - -" } }]);
    expect(variant.ok).toBe(true);
    expect(variant.text).toContain("pad B/calm chord");
  });

  it("writes a clip on an occurrence where the track has no template", () => {
    const result = apply([{ kind: "setClip", address: { track: "lead", section: "A", occurrence: 1, variant: null }, patch: { kind: "melody", pattern: "1 2 3 4" } }]);

    expect(result.ok).toBe(true);
    expect(result.text).toContain('lead A#1 melody "1 2 3 4"');
    expect(result.text).not.toMatch(/^lead A melody/mu);

    const missingKind = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "setClip", address: { track: "lead", section: "A", occurrence: 1, variant: null }, patch: { pattern: "1" } }]);

    expect(missingKind.ok).toBe(false);
  });

  it("keeps a new clip on the variant it was written for when the track has no template there", () => {
    const result = apply([
      { kind: "setTrack", track: "choir", sound: "synth/warm-pad", role: "pad" },
      { kind: "setClip", address: { track: "choir", section: "B", occurrence: null, variant: "calm" }, patch: { kind: "chord", pattern: "1 - - -" } },
    ]);

    expect(result.ok).toBe(true);
    expect(result.text).toContain('choir B/calm chord "1 - - -"');
    expect(result.text).not.toMatch(/^choir B chord/mu);
  });

  it("writes the piano roll's notes of a plain notes clip without repeating them again", () => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{
      kind: "editClipNotes",
      address: { track: "lead", section: "B", occurrence: null, variant: "calm" },
      notes: [{ midi: 69, onsetTick: 0, durationTicks: 1920, velocity: 70 }],
    }]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.text).toContain("lead B/calm notes repeat=off A4@0:1/2:v70");
    }
  });

  it("round-trips chords, tracks, layers, macros, form bars, header, section, mix and master", () => {
    const cases: ReadonlyArray<{ command: ScoreCommand; contains: string }> = [
      { command: { kind: "setChords", section: "A", variant: null, symbols: ["i7", "iv7"] }, contains: "chords A: i7 | iv7" },
      { command: { kind: "setTrack", track: "lead", sound: "sfz/vcsl/oboe" }, contains: "track lead sound=sfz/vcsl/oboe" },
      { command: { kind: "setLayer", name: "drums/max", parent: "drums", level: 3 }, contains: "layer drums/max of drums level=3" },
      { command: { kind: "setMacro", track: "bass", name: "growl", target: "sound.cutoff", range: "0.2..0.8" }, contains: "macro bass.growl = sound.cutoff range=0.2..0.8" },
      { command: { kind: "setFormBars", section: "A", variant: null, occurrence: 2, bars: 4 }, contains: "form intro:4 A:8 B:8 A:4 B/calm:8 outro:4" },
      { command: { kind: "setHeader", tempo: 100 }, contains: "song tempo=100 key=D:dorian" },
      { command: { kind: "setSection", section: "A", tempo: 90 }, contains: "section A tempo=90" },
      { command: { kind: "setMix", track: "pad", params: { level: -3 } }, contains: "pad level=-3" },
      { command: { kind: "adjustMix", track: "pad", deltas: { brightness: -0.08, drive: 0.15 } }, contains: "pad brightness=0.42 drive=0.15" },
      { command: { kind: "removeMix", track: "bass" }, contains: "mix lead space=0.35 brightness=0.6" },
      { command: { kind: "setMaster", params: { loudness: "-14" } }, contains: "master target=streaming loudness=-14" },
    ];

    const removed = apply([{ kind: "setMaster", params: { loudness: "-14" } }, { kind: "setMaster", params: { loudness: "" } }]);

    expect(removed.ok).toBe(true);
    expect(removed.ok ? removed.text : "loudness").not.toContain("loudness");

    for (const { command, contains } of cases) {
      const result = apply([command]);
      expect(result.ok, JSON.stringify(command)).toBe(true);
      expect(result.text, JSON.stringify(command)).toContain(contains);
    }
  });

  it("starts intents on an unset track from what it plays: the default send of a send role", () => {
    const closer = apply([{ kind: "adjustMix", track: "pad", deltas: MixIntentResolver.deltas(["closer"]) ?? {} }]);
    const back = apply([{ kind: "adjustMix", track: "pad", deltas: MixIntentResolver.deltas(["further back"]) ?? {} }]);
    const room = apply([{ kind: "adjustMix", track: "drums", deltas: MixIntentResolver.deltas(["more room"]) ?? {} }]);

    expect(closer.text).toContain("; pad space=0.101 level=1\n");
    expect(closer.text).not.toContain("pad space=0.101 room");
    expect(back.text).toContain("; pad space=0.431 level=-1\n");
    expect(room.text).toContain("; drums room=0.2\n");
  });

  it("adjusts existing mix values relative to the current entry and clamps to the range", () => {
    const result = apply([
      { kind: "adjustMix", track: "bass", deltas: { level: -3, space: 0.5 } },
      { kind: "setMix", track: "lead", params: { pan: 1 } },
      { kind: "adjustMix", track: "lead", deltas: { pan: 2 } },
    ]);

    expect(result.ok).toBe(true);
    expect(result.text).toContain("bass level=0 space=0.6");
    expect(result.text).toContain("lead space=0.35 brightness=0.6 pan=1");

    const zero = ScoreTransactionEngine.applyBatch(result.text, [{ kind: "adjustMix", track: "bass", deltas: { level: 0 } }]);

    expect(zero.ok).toBe(true);

    if (zero.ok) {
      expect(zero.text).toBe(result.text);
    }

    const unknown = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "adjustMix", track: "pad", deltas: { ghost: 1 } }]);

    expect(unknown.ok).toBe(false);

    if (!unknown.ok) {
      expect(unknown.error).toContain("Unknown mix parameter");
    }

    const oversized = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "adjustMix", track: "pad", deltas: { brightness: 5 } }]);

    expect(oversized.ok).toBe(false);

    if (!oversized.ok) {
      expect(oversized.error).toContain("delta must be within");
    }
  });

  it("inserts form entries and shifts occurrence overrides to follow their entries", () => {
    const result = apply([
      { kind: "setClip", address: { track: "lead", section: "A", occurrence: 2, variant: null }, patch: { pattern: "1 - - -" } },
      { kind: "insertFormEntry", index: 1, section: "A", variant: null, bars: 8 },
    ]);

    expect(result.ok).toBe(true);
    expect(result.text).toContain("lead A#3 melody");
    expect(result.text).not.toContain("lead A#2 melody");
  });

  it("removes form entries, drops their overrides and renumbers the following ones", () => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "removeFormEntry", index: 1 }]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.text).toContain("form intro:4 B:8 A:8 B/calm:8 outro:4");
      expect(result.text).toContain("lead A#1 melody");
    }
  });

  it("moves form entries and refuses reordering a group with occurrence overrides", () => {
    const moved = apply([{ kind: "moveFormEntry", from: 2, to: 4 }]);
    expect(moved.ok).toBe(true);
    expect(moved.text).toContain("form intro:4 A:8 A:8 B/calm:8 B:8 outro:4");

    const refused = apply([{ kind: "moveFormEntry", from: 1, to: 3 }]);
    expect(refused.ok).toBe(false);
  });

  it("selects a variant for one occurrence and renames a section everywhere", () => {
    const variant = apply([{ kind: "setFormEntryVariant", index: 5, variant: "short" }]);
    expect(variant.ok).toBe(true);
    expect(variant.text).toContain("outro/short:4");

    const renamed = apply([{ kind: "renameSection", from: "B", to: "Verse" }]);
    expect(renamed.ok).toBe(true);
    expect(renamed.text).toContain("form intro:4 A:8 Verse:8 A:8 Verse/calm:8 outro:4");
    expect(renamed.text).toContain("chords Verse: bIII");
    expect(renamed.text).toContain("lead Verse melody");
    expect(renamed.text).not.toContain("lead B melody");
  });

  it("removes tracks and layers with their dependent clips and macros", () => {
    const track = apply([{ kind: "removeTrack", track: "lead" }]);
    expect(track.ok).toBe(true);
    expect(track.text).not.toContain("track lead");
    expect(track.text).not.toContain("lead B melody");

    const layer = apply([{ kind: "removeLayer", name: "drums/intense" }]);
    expect(layer.ok).toBe(true);
    expect(layer.text).not.toContain("layer drums/intense");
  });

  it("freezes one clip as a single transaction and reports inactive macros", () => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "freezeClip", address: { track: "drums", section: "A", occurrence: null, variant: null } }]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.text).toContain("drums A notes");
      expect(result.text).toContain("performed");
      expect(result.inactiveMacros).toContain("drums.energy");
    }
  });

  it("freezes a ref clip through its resolved target with provenance", () => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "freezeClip", address: { track: "drums", section: "B", occurrence: null, variant: null } }]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.text).toContain("drums B notes");
      expect(result.text).toContain('from="ref @A seed=7 gen=1"');
      expect(result.text).not.toContain("drums B @A");
    }
  });

  it("freezes chord, drum and shifted line clips without changing the performed events", () => {
    const text = EXAMPLE_SCORE.replace('bass A line "', 'bass A line oct=-1 transpose=2 "');
    const before = ExpansionEngine.expand(ScoreParser.parse({ text }));

    const result = ScoreTransactionEngine.applyBatch(text, [
      { kind: "freezeClip", address: { track: "pad", section: "A", occurrence: null, variant: null } },
      { kind: "freezeClip", address: { track: "drums", section: "A", occurrence: null, variant: null } },
      { kind: "freezeClip", address: { track: "bass", section: "A", occurrence: null, variant: null } },
    ]);

    expect(result.ok).toBe(true);

    if (!result.ok) {
      return;
    }

    const after = ExpansionEngine.expand(ScoreParser.parse({ text: result.text }));

    const key = (event: NoteEvent): string => `${event.source.track}:${event.onsetTick}:${event.midi}:${event.durationTicks}:${event.velocity}`;

    const pick = (events: typeof before.events): string[] =>
      events
        .filter((event): event is NoteEvent => event.kind === "note" && ["pad", "drums", "bass"].includes(event.source.track) && event.source.section === "A" && event.source.occurrence === 1)
        .map((event) => key(event))
        .sort();

    expect(pick(after.events)).toEqual(pick(before.events));
  });

  it("edits a generated clip's notes as one freeze with provenance", () => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{
      kind: "editClipNotes",
      address: { track: "drums", section: "A", occurrence: null, variant: null },
      notes: [
        { midi: 36, onsetTick: 0, durationTicks: 480, velocity: 100 },
        { midi: 38, onsetTick: 1920, durationTicks: 480, velocity: 90 },
      ],
    }]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.text).toContain("drums A notes");
      expect(result.text).toContain("performed");
      expect(result.text).toContain('from="drums k . . . s . . k . . k . s . . . seed=7 gen=1"');
      expect(result.text).toContain("C2@0:1/8:v100");
      expect(result.inactiveMacros).toContain("drums.energy");
    }
  });

  it("freezes a dense 1024-note clip through the piano-roll edit path", () => {
    const result = ScoreTransactionEngine.applyBatch(DENSE_SCORE, [{
      kind: "editClipNotes",
      address: { track: "hats", section: "A", occurrence: null, variant: null },
      notes: denseNotes(1024),
    }]);

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.text).toContain("hats A notes");
      expect(result.text).toContain("performed");
    }
  });

  it("rephrases the refusal above the piano-roll note cap", () => {
    const count = SCORE_LIMITS.maxEditNotes + 1;

    const result = ScoreTransactionEngine.applyBatch(DENSE_SCORE, [{
      kind: "editClipNotes",
      address: { track: "hats", section: "A", occurrence: null, variant: null },
      notes: denseNotes(count),
    }]);

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.error).toContain(`This clip has ${count} notes; the piano roll handles up to ${SCORE_LIMITS.maxEditNotes}.`);
      expect(result.error).toContain("Edit the clip text or shorten the section.");
    }
  });

  const hostile: ReadonlyArray<{ name: string; command: ScoreCommand }> = [
    {
      name: "pattern line injection",
      command: { kind: "setClip", address: { track: "lead", section: "B", occurrence: null, variant: null }, patch: { pattern: '1 2"\ntrack evil sound=x role=bass' } },
    },
    { name: "chord line injection", command: { kind: "setChords", section: "A", variant: null, symbols: ["i7\nform hack"] } },
    { name: "macro target line injection", command: { kind: "setMacro", track: "bass", name: "x", target: "gen.density\nmix x level=1" } },
    { name: "macro on an unknown track", command: { kind: "setMacro", track: "ghost", name: "d", target: "gen.density" } },
    { name: "layer level NaN", command: { kind: "setLayer", name: "drums/x", parent: "drums", level: Number.NaN } },
    { name: "layer level below one", command: { kind: "setLayer", name: "drums/x", parent: "drums", level: -1 } },
    { name: "humanize NaN", command: { kind: "setClip", address: { track: "drums", section: "A", occurrence: null, variant: null }, patch: { params: { humanize: Number.NaN } } } },
    { name: "humanize 1e308", command: { kind: "setClip", address: { track: "drums", section: "A", occurrence: null, variant: null }, patch: { params: { humanize: 1e308 } } } },
    { name: "transpose beyond ±48", command: { kind: "setClip", address: { track: "lead", section: "B", occurrence: null, variant: null }, patch: { params: { transpose: 49 } } } },
    { name: "velocity outside 1–127", command: { kind: "setClip", address: { track: "lead", section: "B", occurrence: null, variant: null }, patch: { params: { vel: 200 } } } },
    { name: "bad parameter name", command: { kind: "setClip", address: { track: "lead", section: "B", occurrence: null, variant: null }, patch: { params: { "bad name": 1 } } } },
    { name: "track name line injection", command: { kind: "setTrack", track: "evil\ntrack x", sound: "s", role: "pad" } },
    { name: "form bars beyond the expansion limit", command: { kind: "setFormBars", section: "A", variant: null, occurrence: 1, bars: 1e9 } },
    { name: "form entry beyond the expansion limit", command: { kind: "insertFormEntry", index: 0, section: "intro", variant: null, bars: 1e9 } },
    { name: "unknown chord section", command: { kind: "setChords", section: "ZZ", variant: null, symbols: ["i7"] } },
    { name: "unknown clip section", command: { kind: "setClip", address: { track: "lead", section: "ZZ", occurrence: null, variant: null }, patch: { pattern: "1" } } },
    {
      name: "note pitch out of range",
      command: { kind: "editClipNotes", address: { track: "drums", section: "A", occurrence: null, variant: null }, notes: [{ midi: 200, onsetTick: 0, durationTicks: 240, velocity: 90 }] },
    },
    {
      name: "note velocity out of range",
      command: { kind: "editClipNotes", address: { track: "drums", section: "A", occurrence: null, variant: null }, notes: [{ midi: 36, onsetTick: 0, durationTicks: 240, velocity: 0 }] },
    },
    {
      name: "note articulation with whitespace",
      command: {
        kind: "editClipNotes",
        address: { track: "drums", section: "A", occurrence: null, variant: null },
        notes: [{ midi: 36, onsetTick: 0, durationTicks: 240, velocity: 90, articulation: "a b" }],
      },
    },
  ];

  it.each(hostile)("refuses hostile command: $name", ({ command }) => {
    const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [command]);

    expect(result.ok, JSON.stringify(command)).toBe(false);
  });

  it("refuses an empty batch", () => {
    expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, []).ok).toBe(false);
  });
});
