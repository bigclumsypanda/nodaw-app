import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { AGENT_SYSTEM_INSTRUCTIONS } from "@/Application/Agents/Config/AgentInstructions";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { AUDIO_ENGINE_VERSION } from "@/Application/Audio/Config/AudioPlanConfig";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { AppContentRoot } from "./Bench/AppContentRoot";
import { BenchStemMeasurements } from "./Bench/BenchStemMeasurements";
import { REFERENCE_SONG_DIRECTORY } from "./Bench/Config/ReferenceSongBenchConfig";
import { InstalledContentCatalog } from "./Bench/InstalledContentCatalog";
import { ReferenceSongBench } from "./Bench/ReferenceSongBench";

const output = process.env["NODAW_BENCH_OUT"] ?? null;

describe("reference songs", () => {
  it("parse, expand and compile cleanly, naming the sound of every track", () => {
    const sources = ReferenceSongBench.sources(REFERENCE_SONG_DIRECTORY, null);

    expect(sources.length).toBeGreaterThanOrEqual(10);

    const problems = sources.flatMap((source) => {
      const song = ReferenceSongBench.compile(source, ContentCatalog.EMPTY);
      const relevant = { ...song, warnings: song.warnings.filter((warning) => warning.reason !== "missing-pack") };
      const unnamed = ScoreParser.parse({ text: source.text }).tracks.filter((track) => track.sound === "").map((track) => `${source.name}: track ${track.name} has no sound`);

      return [...ReferenceSongBench.diagnostics(relevant), ...ReferenceSongBench.substitutions(relevant), ...unnamed];
    });

    expect(problems).toEqual([]);
  });
});

describe.skipIf(output === null)("reference song bench compile", () => {
  it("compiles the selected songs against the installed content", () => {
    const runFolder = output ?? "";
    const sourceFolder = process.env["NODAW_BENCH_SOURCES"] ?? REFERENCE_SONG_DIRECTORY;
    const only = process.env["NODAW_BENCH_ONLY"]?.split(",").filter((name) => name !== "") ?? null;
    const contentRoot = AppContentRoot.resolve();
    const packs = InstalledContentCatalog.load(contentRoot);
    const content = new ContentCatalog(packs);
    const stemsFile = process.env["NODAW_BENCH_STEMS"] ?? null;
    const stems = new BenchStemMeasurements(stemsFile);
    const staticMix = process.env["NODAW_BENCH_STATIC_MIX"] === "1";

    const master = Object.fromEntries(
      (process.env["NODAW_BENCH_MASTER"] ?? "").split(/\s+/u).filter((pair) => pair.includes("=")).map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]),
    );

    const songs = ReferenceSongBench.sources(sourceFolder, only).map((source) => ({ source, song: ReferenceSongBench.compile(source, content, { stems, staticMix, master }) }));
    const substitutions = songs.flatMap(({ song }) => ReferenceSongBench.substitutions(song));
    const diagnostics = songs.flatMap(({ song }) => ReferenceSongBench.diagnostics(song));

    if (songs.length === 0) {
      throw new Error(`no .nds scores matched in ${sourceFolder}`);
    }

    if (substitutions.length > 0) {
      throw new Error(`reference songs cannot be rendered faithfully:\n${substitutions.join("\n")}`);
    }

    if (diagnostics.length > 0) {
      process.stdout.write(`[bench] score diagnostics (rendered as the app plays them):\n${diagnostics.join("\n")}\n`);
    }

    fs.mkdirSync(path.join(runFolder, "plans"), { recursive: true });
    fs.mkdirSync(path.join(runFolder, "scores"), { recursive: true });
    fs.mkdirSync(path.join(runFolder, "stems"), { recursive: true });
    fs.mkdirSync(path.join(runFolder, "render-ahead"), { recursive: true });

    for (const { source, song } of songs) {
      fs.writeFileSync(path.join(runFolder, "plans", `${song.name}.json`), JSON.stringify(song.plan));
      fs.writeFileSync(path.join(runFolder, "scores", `${song.name}.nds`), source.text);
      fs.writeFileSync(path.join(runFolder, "render-ahead", `${song.name}.json`), JSON.stringify({ tracks: song.renderAhead.tracks }));

      if (song.automix.pending.length > 0) {
        fs.writeFileSync(path.join(runFolder, "stems", `${song.name}.json`), JSON.stringify({ stems: song.automix.pending.map(({ key, plan, windows }) => ({ key, plan, windows })) }));
      }

      if (source.sounds.size > 0) {
        fs.writeFileSync(path.join(runFolder, "scores", `${song.name}.sounds.json`), JSON.stringify(Object.fromEntries(source.sounds), null, 2));
      }
    }

    const toolSchemas = AgentToolSetFactory.definitions().map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.inputSchema }));

    const summary = {
      sources: sourceFolder,
      contentRoot,
      engineVersion: AUDIO_ENGINE_VERSION,
      packs: packs.map((pack) => ({ id: pack.id, version: pack.version, hash: pack.hash })),
      prompt: { systemChars: AGENT_SYSTEM_INSTRUCTIONS.length, toolSchemaChars: JSON.stringify(toolSchemas).length },
      songs: songs.map(({ song }) => ({
        name: song.name,
        seed: song.seed,
        dependencies: song.plan.dependencies,
        events: song.plan.events.length,
        diagnostics: song.diagnostics.length,
        automix: song.automix.tracks.map((decision) => ({
          track: decision.track,
          role: decision.role,
          state: decision.state,
          stemLufs: decision.stemLufs,
          trimDb: decision.trimDb,
          cuts: decision.cuts.length,
        })),
        master: {
          state: song.automix.master.state,
          profile: song.automix.master.profile,
          eq: song.automix.master.bands,
          loudness: song.automix.master.loudness,
          distanceDb: ReferenceSongBench.tonalDistance(song),
        },
      })),
    };

    fs.writeFileSync(path.join(runFolder, "compile.json"), `${JSON.stringify(summary, null, 2)}\n`);
    expect(songs.length).toBeGreaterThan(0);
  });
});
