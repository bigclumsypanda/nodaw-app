import { describe, expect, it } from "vitest";

import { CHAT_ONLY_TOOL_NAMES } from "@/Application/Agents/Config/AgentToolNames";
import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ToolResultContentBuilder } from "@/Application/Agents/Tools/ToolResultContentBuilder";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seededService(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Toolset");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

function tool(service: ProjectFileService, name: string): NoDawBoundTool
{
  const found = AgentToolSetFactory.create({ projectFiles: service }).find((entry) => entry.name === name);

  if (found === undefined) {
    throw new Error(`missing tool ${name}`);
  }

  return found;
}

async function call(service: ProjectFileService, name: string, input: Record<string, unknown>)
{
  return tool(service, name).handle(input, { contextKey: "test", isCurrent: () => true });
}

async function revision(service: ProjectFileService): Promise<string>
{
  const outcome = await call(service, "get_song", {});

  if (!outcome.ok) {
    throw new Error(outcome.error);
  }

  return (outcome.data as { revision: string }).revision;
}

describe("v1 music toolset", () => {
  it("exposes exactly the shared catalog names in chat", () => {
    const names = AgentToolSetFactory.create({ projectFiles: seededService() }).map((entry) => entry.name);

    expect(names).toEqual([
      "get_song",
      "songs",
      "read_track",
      "read_project_file",
      "find_sounds",
      "browse_sounds",
      "style_card",
      "listen",
      "set_song",
      "write_tracks",
      "edit_track",
      "remove_tracks",
      "duplicate_tracks",
      "set_sound",
      "set_mix",
      "automate",
      "set_effects",
      "add_controls",
      "make_variants",
      "write_sfx",
      "make_sfx",
      "make_template",
      "libraries",
      "gear",
      "plugins",
      "export_songs",
      "render_sfx",
      "content",
      "studio",
      "project_instructions",
    ]);
  });

  it("offers the ways of asking the user in chat only, each while the project has it on", () => {
    const projectFiles = seededService();
    const inquiries = new AgentInquiries();

    const resources = (questions: boolean, soundChoices: boolean) => ({
      instructions: "",
      skills: [],
      loadSkill: () => Promise.resolve(null),
      readSkillResource: () => Promise.resolve(null),
      interactions: { questions, soundChoices },
    });

    const chat = (questions: boolean, soundChoices: boolean) =>
      AgentToolSetFactory.create({ projectFiles, inquiries, resources: resources(questions, soundChoices) }).map((entry) => entry.name).filter((name) =>
        CHAT_ONLY_TOOL_NAMES.some((only) => only === name)
      );

    expect(chat(true, true)).toEqual(["ask_question", "offer_sounds"]);
    expect(chat(false, true)).toEqual(["offer_sounds"]);
    expect(chat(false, false)).toEqual([]);
    expect(AgentToolSetFactory.create({ projectFiles, resources: resources(true, true) }).some((entry) => entry.name === "ask_question")).toBe(false);
    expect(AgentToolSetFactory.createForMcp({ projectFiles, inquiries, resources: resources(true, true) }).some((entry) => CHAT_ONLY_TOOL_NAMES.some((only) => only === entry.name))).toBe(false);
  });

  it("reads the outline and one track with raw score lines", async () => {
    const service = seededService();
    const outline = await call(service, "get_song", {});

    expect(outline.ok).toBe(true);
    const data = outline.ok ? (outline.data as { revision: string; form: string[]; tracks: unknown[] }) : null;

    expect(data?.form).toContain("A#2:8");
    expect(data?.tracks).toHaveLength(4);

    const track = await call(service, "read_track", { track: "lead", section: "A", occurrence: 2 });

    expect(track.ok).toBe(true);
    const trackData = track.ok ? (track.data as { clips: Array<{ at: string; line: string }> }) : null;

    expect(trackData?.clips).toHaveLength(1);
    expect(trackData?.clips[0]?.at).toBe("lead@A#2");
    expect(trackData?.clips[0]?.line).toContain("lead A#2 melody");
  });

  it("writes tracks, clips and macros as one atomic Undo step", async () => {
    const service = seededService();
    const before = service.activeSong().score;

    const outcome = await call(service, "write_tracks", {
      revision: await revision(service),
      tracks: [
        {
          id: "keys",
          role: "keys",
          sound: "synth/e-piano",
          clips: [{ section: "A", kind: "chord", pattern: "1 . . .", params: { voicing: "close" } }],
          macros: [{ name: "brightness", target: "sound.cutoff", range: "0..1", default: "0.5" }],
        },
      ],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("track keys sound=synth/e-piano role=keys");
    expect(service.activeSong().score).toContain("keys A chord");
    expect(service.activeSong().score).toContain("macro keys.brightness = sound.cutoff");

    service.undo();
    expect(service.activeSong().score).toBe(before);
  });

  it("gives a layer its own articulation", async () => {
    const service = seededService();

    const outcome = await call(service, "write_tracks", {
      revision: await revision(service),
      tracks: [{ id: "lead-pizz", layer: { parent: "lead", level: 2, articulation: "pizzicato" }, clips: [{ section: "A", kind: "melody", pattern: "1 . 3 ." }] }],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("layer lead-pizz of lead level=2 articulation=pizzicato");
  });

  it("keeps an existing track's sound when an entry names its role but no sound", async () => {
    const service = seededService();

    const outcome = await call(service, "write_tracks", { revision: await revision(service), tracks: [{ id: "lead", role: "lead", clips: [{ section: "A", kind: "melody", pattern: "1 . 3 ." }] }] });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("track lead sound=sfz/vcsl/flute role=lead");
    expect(JSON.stringify(outcome.ok ? outcome.data : {})).not.toContain("placeholder");
  });

  it("offers the effect presets made for each new part it writes, and the drum bus its glue", async () => {
    const service = seededService();

    const outcome = await call(service, "write_tracks", {
      revision: await revision(service),
      tracks: [
        { id: "beat", role: "drums", sound: "drum/kit-trap", clips: [{ section: "A", kind: "drums", pattern: "k . s ." }] },
        { id: "keys2", role: "keys", sound: "synth/e-piano", clips: [{ section: "A", kind: "chord", pattern: "1 . . ." }] },
        { id: "lead", role: "lead", clips: [{ section: "A", kind: "melody", pattern: "1 . 3 ." }] },
      ],
    });

    expect(outcome.ok ? "" : outcome.error).toBe("");

    expect(outcome.ok ? (outcome.data as { effects?: unknown }).effects : null).toMatchObject({
      tracks: [{ track: "beat", presets: ["punchy-drums", "drum-glue"] }, { track: "keys2", presets: ["warm-keys", "epiano", "lofi-tape"] }, { track: "bus:drums", presets: ["drum-glue"] }],
    });
  });

  it("leaves out a clip with an unknown parameter or an unplayable melody, says why, and applies the rest", async () => {
    const service = seededService();

    const write = async (clip: Record<string, unknown>): Promise<Awaited<ReturnType<typeof call>>> =>
      call(service, "write_tracks", { revision: await revision(service), tracks: [{ id: "hook", role: "lead", sound: "synth/saw-lead", clips: [{ section: "A", ...clip }] }] });

    const rhythm = await write({ kind: "chord", params: { rhythm: "1 . . . 1 . . ." } });
    const durations = await write({ kind: "melody", pattern: "a4:1/2 g4:1/2" });
    const line = await write({ kind: "line", pattern: "c3:1/4 e3:1/4" });

    expect(rhythm.ok ? rhythm.summary : "").toMatch(/NOT applied 1 of 2: clip hook@A: Unknown clip parameter `rhythm`\..*quoted pattern/u);

    for (const refused of [durations, line]) {
      expect(refused.ok ? refused.summary : "").toContain("durations belong to `notes`");
    }

    expect(service.activeSong().score).toContain("track hook sound=synth/saw-lead role=lead");
    expect(service.activeSong().score).not.toMatch(/^hook A/mu);

    for (const valid of [{ kind: "melody", pattern: "5 - 3 . | 1 - - -" }, { kind: "notes", pattern: "a4:1/2 g4:1/2" }, { kind: "chord", pattern: "1 . . . 1 . . ." }]) {
      expect((await write(valid)).ok, valid.kind).toBe(true);
    }
  });

  it("reports an identical batch as no changes instead of progress", async () => {
    const service = seededService();
    const input = { tracks: [{ id: "keys", role: "keys" }] };
    const first = await call(service, "write_tracks", { revision: await revision(service), ...input });

    expect(first.ok).toBe(true);

    const second = await call(service, "write_tracks", { revision: await revision(service), ...input });

    expect(second.ok).toBe(true);
    expect(second.ok ? second.summary : "").toContain("no changes");
    expect(second.ok ? second.summary : "").toContain("add clips");

    const secondData = second.ok ? (second.data as { changed: unknown[] }) : null;

    expect(secondData?.changed).toEqual([]);
  });

  it("defaults a new track's sound to its role preset", async () => {
    const service = seededService();

    const outcome = await call(service, "write_tracks", {
      revision: await revision(service),
      tracks: [{ id: "keys2", role: "keys" }],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("track keys2 sound=synth/e-piano role=keys");
    expect(outcome.ok ? JSON.stringify(outcome.data) : "").toContain("find_sounds track=keys2 or browse_sounds path=keys/electric-pianos");
  });

  it("refuses stale revisions with a model-readable message and retries after a re-read", async () => {
    const service = seededService();
    const stale = await revision(service);

    await call(service, "set_mix", { revision: stale, mix: [{ track: "lead", params: { level: -2 } }] });

    const refused = await call(service, "set_mix", { revision: stale, mix: [{ track: "lead", params: { level: -3 } }] });

    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.error).toContain("Stale revision");

    const fresh = await revision(service);
    const retried = await call(service, "set_mix", { revision: fresh, mix: [{ track: "lead", params: { level: -3 } }] });

    expect(retried.ok).toBe(true);
  });

  it("folds a left-out track's clips into its line and turns a spoken control name into one", async () => {
    const service = seededService();

    const outcome = await call(service, "write_tracks", {
      revision: await revision(service),
      tracks: [
        { id: "ghost", role: "pad", sound: "plugin/nowhere/pad", clips: [{ section: "A", kind: "chord", pattern: "1 - - -" }, { section: "B", kind: "chord", pattern: "1 - - -" }] },
        {
          id: "keys2",
          role: "keys",
          sound: "synth/e-piano",
          macros: [{ name: "Kick drive", target: "mix.brightness" }, { name: "Громкость", target: "mix.level" }, { name: "!!", target: "sound.cutoff" }],
        },
      ],
    });

    expect(outcome.ok ? outcome.summary : "").toMatch(/NOT applied 3 of 7: track ghost: .* \(its 2 clips and controls were left out with it\)\. Everything else/u);
    expect(service.activeSong().score).toContain("macro keys2.Kick_drive = mix.brightness");
    expect(service.activeSong().score).toContain("macro keys2.Громкость = mix.level");
    expect(service.activeSong().score).toContain("macro keys2.cutoff = sound.cutoff");
  });

  it("applies the valid edits of a batch and names the one that failed", async () => {
    const service = seededService();

    const outcome = await call(service, "edit_track", {
      revision: await revision(service),
      edits: [
        { address: "lead@B", set: { pattern: "1 - - -" } },
        { address: "ghost@B", set: { pattern: "1 - - -" } },
      ],
    });

    expect(outcome.ok ? outcome.summary : "").toContain("NOT applied 1 of 2: clip ghost@B:");
    expect(service.activeSong().score).toMatch(/^lead B .*"1 - - -"/mu);
  });

  it("keeps a long write_tracks batch when one clip and one control are wrong", async () => {
    const service = seededService();

    const tracks = ["t1", "t2", "t3", "t4"].map((id) => ({
      id,
      role: "keys",
      sound: "synth/e-piano",
      clips: [{ section: "A", kind: "chord", pattern: "1 . . . 1 . . ." }],
      macros: [{ name: `${id}.tone`, target: "mix.brightness" }],
    }));

    tracks.push({
      id: "t5",
      role: "lead",
      sound: "synth/saw-lead",
      clips: [{ section: "A", kind: "melody", pattern: "a4:1/2 g4:1/2" }],
      macros: [{ name: "punch", target: "mix.punch" }, { name: "room", target: "mix.space" }],
    });

    const outcome = await call(service, "write_tracks", { revision: await revision(service), tracks });
    const summary = outcome.ok ? outcome.summary : "";

    expect(summary).toContain("NOT applied 2 of 16: clip t5@A: Token `g4:1/2` carries a duration");
    expect(summary).toContain("; macro t5.punch: Macro target `mix.punch` is not a known parameter. Mix values such as punch, drive, width, room, echo and texture are set once with set_mix");
    expect(service.activeSong().score).toContain("macro t5.room = send.space");
    expect(service.activeSong().score).toContain("macro t1.tone = mix.brightness");
    expect(service.activeSong().score).toMatch(/^t4 A chord/mu);
  });

  it("edits the second A only through copy-on-write occurrence overrides", async () => {
    const service = seededService();

    const outcome = await call(service, "edit_track", {
      revision: await revision(service),
      edits: [{ address: "lead@A#2", set: { pattern: "1 - 2 -" } }],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain('lead A#2 melody "1 - 2 -"');
    expect(service.activeSong().score).toContain('lead B melody "5 6 | 1\' - 7 6 | 5 - 3 - | 2 - - -"');
  });

  it("sets a preset with macros and a custom patch in one call", async () => {
    const service = seededService();

    const outcome = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [
        {
          track: "lead",
          preset: "fm/glass-bell",
          macros: [{ name: "space", target: "sound.space", range: "0..1", default: "0.4" }],
        },
        {
          track: "pad",
          patch: {
            name: "pad1",
            recipe: "osc saw level=0.5 | filter lp cutoff=900 res=1.1 | env amp a=0.4 d=0.5 s=0.85 r=0.9 -> amp | gain level=0.9",
          },
        },
      ],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("track lead sound=fm/glass-bell");
    expect(service.activeSong().score).toContain("macro lead.space = sound.space");
    expect(service.activeSong().score).toContain("patch pad1 = osc saw level=0.5");
    expect(service.activeSong().score).toContain("track pad sound=patch/pad1");
  });

  it("reads set_sound's `sound` as the preset, the word write_tracks uses", async () => {
    const service = seededService();

    const outcome = await call(service, "set_sound", { revision: await revision(service), sounds: [{ track: "lead", sound: "fm/glass-bell" }] });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("track lead sound=fm/glass-bell");
  });

  it("creates an exclusive variant with copies and an additive layer", async () => {
    const service = seededService();

    const outcome = await call(service, "make_variants", {
      revision: await revision(service),
      variants: [{ section: "A", variant: "calm" }],
      layers: [{ name: "pad/air", parent: "pad", level: 2, sound: "synth/glass-pad" }],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("A/calm");
    expect(service.activeSong().score).toContain("pad A/calm chord");
    expect(service.activeSong().score).toContain("layer pad/air of pad level=2 sound=synth/glass-pad");
  });

  it("edits a fresh project that has never been seeded", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Fresh");
    expect(service.activeSong().score).toBe("");

    const first = await call(service, "set_song", {
      revision: await revision(service),
      header: { tempo: 80, keyTonic: "A", keyMode: "aeolian" },
      form: [{ section: "A", bars: 8 }, { section: "rit", bars: 2 }],
      sections: [{ section: "rit", tempo: 62 }],
      chords: [{ section: "A", symbols: ["i", "VI"] }],
    });

    expect(first.ok).toBe(true);
    expect(service.activeSong().score).toContain("song tempo=80 key=A:aeolian");
    expect(service.activeSong().score).toContain("form A:8 rit:2");
    expect(service.activeSong().score).toContain("section rit tempo=62");

    const second = await call(service, "write_tracks", {
      revision: await revision(service),
      tracks: [{ id: "pad", role: "pad", sound: "synth/warm-pad", clips: [{ section: "A", kind: "chord", pattern: "1 . . ." }] }],
    });

    expect(second.ok).toBe(true);
    expect(service.activeSong().score).toContain("track pad sound=synth/warm-pad role=pad");
  });

  it("computes form occurrences from the evolving list", async () => {
    const service = seededService();

    const outcome = await call(service, "set_song", {
      revision: await revision(service),
      form: [
        { section: "A", bars: 8 },
        { section: "A", bars: 8 },
        { section: "A", bars: 4 },
      ],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("form A:8 A:8 A:4");
  });

  it("keeps the clips of the sections a shorter form still plays", async () => {
    const service = seededService();

    const outcome = await call(service, "set_song", {
      revision: await revision(service),
      form: [
        { section: "B", bars: 8 },
        { section: "A", bars: 4 },
      ],
    });

    const score = service.activeSong().score;

    expect(outcome.ok).toBe(true);
    expect(score).toContain("form B:8 A:4");
    expect(score).toContain('lead B melody "5 6');
    expect(score).toContain('bass A line "c1');
    expect(score).not.toContain("lead A#2");
  });

  it("shows patches with their users and refuses silent cross-track overwrites", async () => {
    const service = seededService();
    const recipe = "osc saw level=0.5 | env amp a=0.01 d=0.2 s=0.7 r=0.3 -> amp";

    const first = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [{ track: "lead", patch: { name: "q", recipe } }],
    });

    expect(first.ok).toBe(true);

    const outline = await call(service, "get_song", {});
    const patches = outline.ok ? (outline.data as { patches: Array<{ id: string; usedBy: string[] }> }).patches : [];

    expect(patches.find((patch) => patch.id === "q")?.usedBy).toEqual(["lead"]);

    const track = await call(service, "read_track", { track: "lead" });
    const trackData = track.ok ? (track.data as { patch?: { id: string; recipe: string } }) : null;

    expect(trackData?.patch?.recipe).toBe(recipe);

    const reused = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [{ track: "pad", patch: { name: "q", recipe } }],
    });

    expect(reused.ok).toBe(false);
    expect(reused.ok ? "" : reused.error).toContain("already used by lead");

    const replaced = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [{ track: "pad", patch: { name: "q", recipe, replace: true } }],
    });

    expect(replaced.ok).toBe(true);
    expect(replaced.ok ? replaced.summary : "").toContain("replaced patch");
  });

  it("rejects out-of-range recipes with named ranges", async () => {
    const service = seededService();

    for (
      const [recipe, expected] of [
        ["osc saw level=2", "level must be within 0..1.5"],
        ["osc saw | filter lp cutoff=30000", "cutoffHz must be within 20..20000 Hz"],
        ["osc saw | lfo wobble rate=5 -> pitch amount=60", "amount must be within -12..12"],
        ["env amp a=0.1 d=0.1 s=0.5 r=0.1 -> amp", "at least one osc, noise, zzfx or sample"],
      ] as const
    ) {
      const outcome = await call(service, "set_sound", {
        revision: await revision(service),
        sounds: [{ track: "lead", patch: { name: "bad", recipe } }],
      });

      expect(outcome.ok, recipe).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(expected);
    }

    const twoAmps = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [{
        track: "lead",
        patch: {
          name: "bad",
          recipe: "osc saw | env amp a=0.1 d=0.1 s=0.5 r=0.1 -> amp | env amp2 a=0.1 d=0.1 s=0.5 r=0.1 -> amp",
        },
      }],
    });

    expect(twoAmps.ok).toBe(false);
    expect(twoAmps.ok ? "" : twoAmps.error).toContain("at most one amp envelope");
  });

  it("returns readable nested-input errors instead of throwing", async () => {
    const service = seededService();

    for (
      const [tool, input, expected] of [
        ["write_tracks", { tracks: [null] }, "tracks[0] must be an object"],
        ["write_tracks", { tracks: [{ id: "keys", clips: [{ pattern: "1" }] }] }, "section is required"],
        ["write_tracks", { tracks: [{ id: "keys", clips: [{ section: "A", kind: "banana" }] }] }, "kind must be one of"],
        ["set_mix", { mix: [{ track: "lead" }] }, "needs params or intents"],
        ["add_controls", { controls: [{}] }, "controls[0].track is required"],
        ["set_song", { master: { target: {} } }, "master.target must be a string or number"],
      ] as const
    ) {
      const outcome = await call(service, tool, { revision: await revision(service), ...input });

      expect(outcome.ok, tool).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(expected);
    }
  });

  it("removes controls when the call passes an empty controls list beside them", async () => {
    const service = seededService();
    const outcome = await call(service, "add_controls", { revision: await revision(service), controls: [], remove: [{ track: "pad", name: "brightness" }] });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).not.toContain("macro pad.brightness");
  });

  it("bounds mix values, layer levels, names, macros and track counts", async () => {
    const service = seededService();

    const cases: Array<[string, Record<string, unknown>, string]> = [
      ["set_mix", { mix: [{ track: "lead", params: { level: 1e9 } }] }, "must be within -60..12"],
      ["set_mix", { mix: [{ track: "lead", params: { banana: 1 } }] }, "Unknown mix parameter"],
      ["write_tracks", { tracks: [{ id: "keys", role: "keys", layer: { parent: "pad", level: 1e9 } }] }, "level must be at most 8"],
      ["write_tracks", { tracks: [{ id: "x".repeat(100), role: "keys" }] }, "at most 64 characters"],
      ["add_controls", { controls: [{ track: "lead", name: "x", target: "sound.banana" }] }, "not a known parameter"],
      ["add_controls", { controls: [{ track: "lead", name: "x", target: "sound.cutoff", range: "0..1", default: "5" }] }, "must be within its range"],
      ["write_tracks", { tracks: Array.from({ length: 100 }, (_, index) => ({ id: `t${index}`, role: "keys" })) }, "at most 64 items"],
    ];

    for (const [tool, input, expected] of cases) {
      const outcome = await call(service, tool, { revision: await revision(service), ...input });

      expect(outcome.ok, expected).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(expected);
    }
  });

  it("applies semantic mix intents and lets raw params win", async () => {
    const service = seededService();

    const outcome = await call(service, "set_mix", {
      revision: await revision(service),
      mix: [
        { track: "pad", intents: ["warmer", "further back"] },
        { track: "lead", intents: ["brighter"], params: { brightness: 0.2 } },
      ],
    });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("pad brightness=0.42 drive=0.15 space=0.431 level=-1");
    expect(service.activeSong().score).toContain("lead space=0.35 brightness=0.2");

    expect(outcome.ok ? (outcome.data as { mix?: unknown }).mix : null).toEqual([
      { track: "pad", intents: ["warmer", "further back"] },
      { track: "lead", intents: ["brighter"], params: { brightness: 0.2 } },
    ]);

    const unknown = await call(service, "set_mix", {
      revision: await revision(service),
      mix: [{ track: "pad", intents: ["ghost"] }],
    });

    expect(unknown.ok).toBe(false);
    expect(unknown.ok ? "" : unknown.error).toContain("must be one of");
  });

  it("reports new compile warnings in the tool result and get_song", async () => {
    const service = seededService();

    const outcome = await call(service, "write_tracks", {
      revision: await revision(service),
      tracks: [{ id: "keys", role: "keys", sound: "synth/does-not-exist" }],
    });

    expect(outcome.ok).toBe(true);
    const data = outcome.ok ? (outcome.data as { warnings?: string[] }) : null;

    expect(data?.warnings?.[0]).toContain("not available");
    expect(outcome.ok ? outcome.summary : "").toContain("warning:");

    const outline = await call(service, "get_song", {});

    expect(outline.ok ? JSON.stringify(outline.data) : "").toContain("not available");
  });

  it("refuses unknown variant sections and places variants after their base", async () => {
    const service = seededService();

    const unknown = await call(service, "make_variants", {
      revision: await revision(service),
      variants: [{ section: "ZZ", variant: "calm" }],
    });

    expect(unknown.ok).toBe(false);
    expect(unknown.ok ? "" : unknown.error).toContain("unknown section");

    const placed = await call(service, "make_variants", {
      revision: await revision(service),
      variants: [{ section: "A", variant: "calm2" }],
    });

    expect(placed.ok).toBe(true);
    expect(service.activeSong().score).toContain("form intro:4 A:8 B:8 A:8 A/calm2:8 B/calm:8 outro:4");
  });

  it("only advertises macros that the score accepts for every catalog preset", async () => {
    const service = seededService();

    for (const preset of SoundPresetCatalog.presets.filter((entry) => entry.requires === undefined)) {
      const found = await call(service, "find_sounds", { query: preset.id, limit: 24, verbose: true });
      const sounds = found.ok ? (found.data as { sounds: Array<{ id: string; roles: string[]; macros: Array<{ name: string; target: string }> }> }).sounds : [];
      const sound = sounds.find((entry) => entry.id === preset.id);

      expect(sound, preset.id).toBeDefined();

      const written = await call(service, "write_tracks", {
        revision: await revision(service),
        tracks: [{ id: "probe", sound: sound!.id, role: sound!.roles[0], macros: sound!.macros.map((macro) => ({ name: macro.name, target: macro.target })) }],
      });

      expect(written.ok, `${sound!.id}: ${written.ok ? "" : written.error}`).toBe(true);
    }
  }, 20_000);

  it("searches sounds", async () => {
    const service = seededService();
    const sounds = await call(service, "find_sounds", { query: "808", limit: 4 });

    expect(sounds.ok).toBe(true);
    expect(sounds.ok ? JSON.stringify(sounds.data) : "").toContain("drum/kit-trap");
  });

  it("reaches built-in sfx presets through find_sounds and set_sound", async () => {
    const service = seededService();
    const found = await call(service, "find_sounds", { query: "coin", role: "fx", limit: 8 });

    expect(found.ok).toBe(true);
    expect(found.ok ? JSON.stringify(found.data) : "").toContain("sfx/coin");

    const outcome = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [{ track: "lead", preset: "sfx/coin" }],
    });

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(service.activeSong().score).toContain("track lead sound=sfx/coin");
  });

  it("listens with a default window policy and reports specific input errors", async () => {
    const service = seededService();
    const fallback = await call(service, "listen", {});

    expect(fallback.ok).toBe(true);
    const data = fallback.ok ? (fallback.data as { range: { label: string; fromFrame: number; toFrame: number } }) : null;

    expect(data?.range.label).toBe("intro");
    expect(data?.range.toFrame).toBeGreaterThan(data?.range.fromFrame ?? 0);

    for (
      const [input, expected] of [
        [{ section: "A", occurrence: 9 }, "no occurrence #9"],
        [{ section: "A", variant: "nope" }, "no variant"],
        [{ section: "A", fromBar: 1 }, "addressing mode"],
        [{ tracks: ["nope"] }, "unknown track"],
      ] as const
    ) {
      const outcome = await call(service, "listen", input);

      expect(outcome.ok, JSON.stringify(input)).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(expected);
    }
  });

  it("addresses event windows in milliseconds and by placed sound", async () => {
    const service = seededService();

    const milliseconds = await call(service, "listen", { fromMs: 0, toMs: 500 });

    expect(milliseconds.ok, milliseconds.ok ? "" : milliseconds.error).toBe(true);
    const msData = milliseconds.ok ? (milliseconds.data as { range: { label: string; fromFrame: number; toFrame: number } }) : null;

    expect(msData?.range.label).toBe("t 0.00–0.50 s");
    expect((msData?.range.toFrame ?? 0) - (msData?.range.fromFrame ?? 0)).toBe(24_000);

    const recipe = "osc sine level=0.8 oct=2 | filter lp cutoff=2400 res=1.1 | gain level=0.85 | env amp a=0.001 d=0.05 s=0 r=0.04 -> amp";

    expect((await call(service, "write_sfx", { name: "ping", recipe })).ok).toBe(true);
    expect((await call(service, "set_sound", { revision: await revision(service), sounds: [{ track: "lead", preset: "sfx/ping" }] })).ok).toBe(true);

    const sound = await call(service, "listen", { sound: "ping" });

    expect(sound.ok, sound.ok ? "" : sound.error).toBe(true);
    const soundData = sound.ok ? (sound.data as { range: { label: string; fromFrame: number; toFrame: number } }) : null;

    expect(soundData?.range.label).toContain("sfx/ping @");
    expect(soundData?.range.toFrame).toBeGreaterThan(soundData?.range.fromFrame ?? 0);

    const missing = await call(service, "listen", { sound: "nope" });

    expect(missing.ok).toBe(false);
    expect(missing.ok ? "" : missing.error).toContain("not placed");
  });

  it("clamps a long range and renders two periods for the seam metric", async () => {
    const service = seededService();
    const requests: Array<{ fromFrame: number; toFrame: number; periodFrames?: number; plan: { hash: string; tracks: { id: string; solo: boolean }[] } }> = [];
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";

    const port = {
      listenAnalysis: (request: { fromFrame: number; toFrame: number; periodFrames?: number; plan: { hash: string; tracks: { id: string; solo: boolean }[] } }) => {
        requests.push(request);

        return Promise.resolve({
          method: "analysis-v1",
          frames: request.toFrame - request.fromFrame,
          spectrogramPngBase64: png,
          spectrogramWidth: 1_024,
          spectrogramHeight: 256,
          waveform: new Array(1_024).fill(0.1),
          metrics: { loudness: { nonFinite: 0, truePeakDb: -2, integratedLufs: -20 }, bands: { lowDb: -30, midDb: -28, highDb: -34 }, transients: [] },
        });
      },
      analyzeStems: () => Promise.reject(new Error("no stem analysis")),
      cancelStems: () => Promise.resolve(),
      cachedStems: () => Promise.resolve([]),
      pickReference: () => Promise.resolve(null),
      measureReference: () => Promise.reject(new Error("no reference")),
      renderInternalImage: () => Promise.resolve({ pngBase64: png, width: 1_024, height: 384 }),
      exportSong: () => Promise.resolve(null),
      renderSong: () => Promise.reject(new Error("rendering is not available here")),
      pickExportFolder: () => Promise.resolve(null),
      exportSongs: () => Promise.reject(new Error("songs export is not available here")),
      cancelExportSongs: () => Promise.resolve(),
      listenForSongsExportProgress: () => Promise.resolve(() => undefined),
      listenForExportProgress: () => Promise.resolve(() => undefined),
      exportLoop: () => Promise.resolve(null),
      exportStems: () => Promise.resolve(null),
      exportMidi: () => Promise.resolve(null),
      renderExport: () =>
        Promise.resolve({ format: "ogg", mimeType: "audio/ogg", dataBase64: "", bytes: 0, frames: 0, integratedLufs: null, truePeakDb: null, steadyState: true, policy: "steady-state" }),
      exportGame: () => Promise.resolve(null),
      collectProject: () => Promise.resolve(null),
      exportDawproject: () => Promise.resolve(null),
      exportReaper: () => Promise.resolve(null),
      exportSfxVariants: () => Promise.resolve(null),
      sfxMetrics: () => Promise.resolve([]),
    };

    const tools = AgentToolSetFactory.create({ projectFiles: service, analysis: port });
    const listen = tools.find((entry) => entry.name === "listen")!;

    const clamped = await listen.handle({ fromBar: 1 }, { contextKey: "test", isCurrent: () => true });

    expect(clamped.ok).toBe(true);
    expect(clamped.ok ? JSON.stringify(clamped.data) : "").toContain('"clamped":true');
    expect(requests[0]!.toFrame - requests[0]!.fromFrame).toBe(48_000 * 30);
    expect(clamped.ok ? JSON.stringify(clamped.data) : "").not.toContain('"class":"contract"');

    const once = await listen.handle({ section: "intro" }, { contextKey: "test", isCurrent: () => true });

    expect(once.ok && requests[requests.length - 1]!.periodFrames).toBeUndefined();

    const seam = await listen.handle({ section: "intro", loop: true }, { contextKey: "test", isCurrent: () => true });

    expect(seam.ok).toBe(true);
    const last = requests[requests.length - 1]!;

    expect(last.periodFrames).toBeGreaterThan(0);
    expect(last.toFrame - last.fromFrame).toBe((last.periodFrames ?? 0) * 2);

    const first = requests[0]!.plan.tracks[0]!.id;
    const solo = await listen.handle({ section: "intro", tracks: [first] }, { contextKey: "test", isCurrent: () => true });
    const soloed = requests[requests.length - 1]!;

    expect(requests[0]!.plan.tracks.some((track) => track.solo)).toBe(false);
    expect(soloed.plan.tracks.find((track) => track.id === first)?.solo).toBe(true);
    expect(soloed.plan.hash).not.toBe(requests[0]!.plan.hash);
    expect(solo.ok && solo.summary).toContain(`Solo of ${first}:`);
    expect(solo.ok && solo.data).toMatchObject({ solo: [first] });
  });

  it("listens text-only when no analysis port is available", async () => {
    const service = seededService();
    const listen = await call(service, "listen", { section: "A" });

    expect(listen.ok).toBe(true);
    const data = listen.ok ? (listen.data as { findings: unknown[]; image?: unknown; method: string }) : null;

    expect(listen.ok ? listen.summary : "").toContain("unavailable");
    expect(Array.isArray(data?.findings)).toBe(true);
    expect(data?.image).toBeUndefined();
    expect(data?.method).toBe("analysis-v1");
  });

  it("listens with the native port: strip image plus findings", async () => {
    const service = seededService();
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP8z8Dwn4EIwDiqEAAyIQb9wJ0l4QAAAABJRU5ErkJggg==";

    const port = {
      listenAnalysis: () =>
        Promise.resolve({
          method: "analysis-v1",
          frames: 48_000,
          spectrogramPngBase64: png,
          spectrogramWidth: 1_024,
          spectrogramHeight: 256,
          waveform: new Array(1_024).fill(0.2),
          metrics: { loudness: { nonFinite: 0, truePeakDb: -2, integratedLufs: -14 }, bands: { lowDb: -30, midDb: -28, highDb: -34 }, transients: [] },
        }),
      analyzeStems: () => Promise.reject(new Error("no stem analysis")),
      cancelStems: () => Promise.resolve(),
      cachedStems: () => Promise.resolve([]),
      pickReference: () => Promise.resolve(null),
      measureReference: () => Promise.reject(new Error("no reference")),
      renderInternalImage: () => Promise.resolve({ pngBase64: png, width: 1_024, height: 384 }),
      exportSong: () => Promise.resolve(null),
      renderSong: () => Promise.reject(new Error("rendering is not available here")),
      pickExportFolder: () => Promise.resolve(null),
      exportSongs: () => Promise.reject(new Error("songs export is not available here")),
      cancelExportSongs: () => Promise.resolve(),
      listenForSongsExportProgress: () => Promise.resolve(() => undefined),
      listenForExportProgress: () => Promise.resolve(() => undefined),
      exportLoop: () => Promise.resolve(null),
      exportStems: () => Promise.resolve(null),
      exportMidi: () => Promise.resolve(null),
      renderExport: () =>
        Promise.resolve({ format: "ogg", mimeType: "audio/ogg", dataBase64: "", bytes: 0, frames: 0, integratedLufs: null, truePeakDb: null, steadyState: true, policy: "steady-state" }),
      exportGame: () => Promise.resolve(null),
      collectProject: () => Promise.resolve(null),
      exportDawproject: () => Promise.resolve(null),
      exportReaper: () => Promise.resolve(null),
      exportSfxVariants: () => Promise.resolve(null),
      sfxMetrics: () => Promise.resolve([]),
    };

    const tools = AgentToolSetFactory.create({ projectFiles: service, analysis: port });
    const listen = tools.find((entry) => entry.name === "listen")!;
    const outcome = await listen.handle({ section: "A" }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok).toBe(true);
    const data = outcome.ok ? (outcome.data as { image?: { dataBase64: string; mediaType: string } }) : null;

    expect(data?.image?.dataBase64).toBe(png);
    expect(data?.image?.mediaType).toBe("image/png");

    if (!outcome.ok) {
      throw new Error(outcome.error);
    }

    const blocks = ToolResultContentBuilder.build(outcome);

    expect(blocks.some((block) => block.type === "image")).toBe(true);
    expect(blocks.filter((block) => block.type === "text").every((block) => block.type !== "text" || !block.text.includes(png))).toBe(true);
  });

  it("automates values over sections and lists the lanes in get_song", async () => {
    const service = seededService();

    const outcome = await call(service, "automate", {
      revision: await revision(service),
      lanes: [
        { track: "pad", target: "filter", section: "A", from: 0.8, to: 0 },
        { track: "lead", target: "pan", section: "B", occurrence: 1, points: [{ value: -0.5, bar: 1 }, { value: 0.5, bar: 4, beat: 3 }, { value: 0, at: "end" }] },
        { track: "lead", target: "level", section: "nowhere", from: -6, to: 0 },
      ],
    });

    expect(outcome.ok).toBe(true);
    expect(JSON.stringify(outcome.ok && outcome.data)).toContain("nowhere");

    const song = await call(service, "get_song", {});
    const automation = song.ok ? (song.data as { automation: string[] }).automation : [];

    expect(automation).toEqual(["pad.filter A 0.8 -> 0", "lead.pan B#1 -0.5@1 0.5@4.3 0@end"]);

    const removed = await call(service, "automate", { revision: await revision(service), lanes: [{ track: "pad", remove: true }] });

    expect(removed.ok).toBe(true);
    expect(((await call(service, "get_song", {})) as { data: { automation: string[] } }).data.automation).toEqual(["lead.pan B#1 -0.5@1 0.5@4.3 0@end"]);
  });
});
