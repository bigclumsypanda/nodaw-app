import fs from "node:fs";
import path from "node:path";

import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import { AutoMasterTone } from "@/Application/Audio/Models/AutoMasterTone";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { SCORE_EXTENSION, SOUNDS_SUFFIX } from "./Config/ReferenceSongBenchConfig";
import type { CompiledReferenceSong } from "./Interfaces/CompiledReferenceSong";
import type { ReferenceSongSource } from "./Interfaces/ReferenceSongSource";

export class ReferenceSongBench
{
  static sources(directory: string, only: readonly string[] | null): ReferenceSongSource[]
  {
    const names = fs.readdirSync(directory)
      .filter((file) => file.endsWith(SCORE_EXTENSION))
      .map((file) => file.slice(0, -SCORE_EXTENSION.length))
      .filter((name) => only === null || only.includes(name))
      .sort();

    return names.map((name) => ({
      name,
      text: fs.readFileSync(path.join(directory, `${name}${SCORE_EXTENSION}`), "utf8"),
      sounds: ReferenceSongBench.sounds(path.join(directory, `${name}${SOUNDS_SUFFIX}`)),
    }));
  }

  static compile(
    source: ReferenceSongSource,
    content: ContentLookup,
    mix: { readonly stems: StemMeasurementLookup | null; readonly staticMix: boolean; readonly master: Readonly<Record<string, string>> } = { stems: null, staticMix: false, master: {} },
  ): CompiledReferenceSong
  {
    const parsed = ScoreParser.parse({ text: source.text });
    const baseline: Readonly<Record<string, string>> = mix.staticMix ? { automix: "off", tone: "off", mono: "off", clip: "off" } : {};
    const score = { ...parsed, master: { ...parsed.master, ...baseline, ...mix.master } };
    const performed = ExpansionEngine.expand(score);
    const prepared = { mode: "auto" as const, live: (): boolean => false, find: (): null => null };
    const compiled = RenderPlanCompiler.compile({ score, performed, dependencies: [], content, sounds: source.sounds, stems: mix.stems, prepared });

    return {
      name: source.name,
      seed: score.header.seed,
      plan: compiled.plan,
      diagnostics: performed.diagnostics,
      warnings: compiled.warnings,
      automix: compiled.automix,
      renderAhead: compiled.renderAhead,
    };
  }

  static tonalDistance(song: CompiledReferenceSong): number | null
  {
    const master = song.automix.master;

    return master.measuredBandsDb === null ? null : AutoMasterTone.distanceDb(master.measuredBandsDb, master.targetBandsDb, master.toleranceDb);
  }

  static substitutions(song: CompiledReferenceSong): string[]
  {
    return song.warnings.map((warning) => `${song.name}: track ${warning.track} would play ${warning.resolved} instead of ${warning.requested} (${warning.reason}): ${warning.message}`);
  }

  static diagnostics(song: CompiledReferenceSong): string[]
  {
    return song.diagnostics.map((diagnostic) => `${song.name}:${diagnostic.line}:${diagnostic.column} ${diagnostic.code}: ${diagnostic.message}`);
  }

  private static sounds(file: string): ReadonlyMap<string, string>
  {
    if (!fs.existsSync(file)) {
      return new Map();
    }

    return new Map(Object.entries(JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, string>));
  }
}
