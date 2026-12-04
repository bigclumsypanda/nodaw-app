import { FEEL_OFF } from "@/Domain/Music/Expansion/Config/GrooveTemplatesData";
import { GrooveLibrary } from "@/Domain/Music/Expansion/Models/GrooveLibrary";
import { ScoreReferenceParser } from "@/Domain/Music/Score/Models/ScoreReferenceParser";
import type { Score, ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";
import { MIX_RANGES, MIX_SWITCHES } from "../Config/MixRanges";
import type { ScoreCommand } from "../Types/ScoreCommand";
import { ScoreValueValidator } from "./ScoreValueValidator";

export class ScoreStructureCommandValidator
{
  static headerValues(command: {
    readonly tempo?: number;
    readonly keyTonic?: string;
    readonly keyMode?: string;
    readonly meterNum?: number;
    readonly meterDen?: number;
    readonly swing?: number;
    readonly seed?: number;
    readonly gen?: number;
    readonly feel?: string | null;
    readonly feelAmount?: number | null;
  }): string | null
  {
    const feels = [...GrooveLibrary.names(), FEEL_OFF];

    if (command.feel !== undefined && command.feel !== null && !feels.includes(command.feel)) {
      return `Feel \`${command.feel}\` is not one of ${feels.join(", ")}.`;
    }

    if (command.feelAmount !== undefined && command.feelAmount !== null && (!Number.isFinite(command.feelAmount) || command.feelAmount < 0 || command.feelAmount > 1)) {
      return "Feel amount must be a finite number between 0 and 1.";
    }

    if (command.tempo !== undefined && (!Number.isFinite(command.tempo) || command.tempo < 1 || command.tempo > 400)) {
      return "Tempo must be a finite number between 1 and 400.";
    }

    if (command.keyTonic !== undefined && !/^[A-Ga-g][#b]?$/.test(command.keyTonic)) {
      return `Key tonic \`${command.keyTonic}\` must be a note name like \`D\` or \`Bb\`.`;
    }

    if (command.keyMode !== undefined && !/^[a-z][a-z0-9]*$/.test(command.keyMode)) {
      return `Key mode \`${command.keyMode}\` must be a lowercase mode name like \`dorian\`.`;
    }

    if (command.meterNum !== undefined && (!Number.isInteger(command.meterNum) || command.meterNum < 1 || command.meterNum > 32)) {
      return "Meter numerator must be a whole number between 1 and 32.";
    }

    if (command.meterDen !== undefined && (!Number.isInteger(command.meterDen) || command.meterDen < 1 || command.meterDen > 32)) {
      return "Meter denominator must be a whole number between 1 and 32.";
    }

    if (command.swing !== undefined && (!Number.isFinite(command.swing) || command.swing < 0 || command.swing > 1)) {
      return "Swing must be a finite number between 0 and 1.";
    }

    if (command.seed !== undefined && (!Number.isInteger(command.seed) || command.seed < 0)) {
      return "Seed must be a whole number of at least 0.";
    }

    return command.gen !== undefined && (!Number.isInteger(command.gen) || command.gen < 1) ? "Generator version must be a whole number of at least 1." : null;
  }

  static setFormBars(command: Extract<ScoreCommand, { kind: "setFormBars" }>): string | null
  {
    return ScoreValueValidator.identifier(command.section, "Section name", ScoreValueValidator.SECTION_NAME)
      ?? ScoreValueValidator.variant(command.variant)
      ?? ScoreValueValidator.positiveInteger(command.occurrence, "Occurrence")
      ?? ScoreValueValidator.positiveInteger(command.bars, "Bar count");
  }

  static insertFormEntry(score: Score, command: Extract<ScoreCommand, { kind: "insertFormEntry" }>): string | null
  {
    return ScoreValueValidator.formIndex(command.index, score.form.length, true)
      ?? ScoreValueValidator.identifier(command.section, "Section name", ScoreValueValidator.SECTION_NAME)
      ?? ScoreValueValidator.variant(command.variant)
      ?? ScoreValueValidator.positiveInteger(command.bars, "Bar count");
  }

  static formEntryIndex(score: Score, index: number): string | null
  {
    return ScoreValueValidator.formIndex(index, score.form.length, false);
  }

  static trackIndex(length: number, index: number): string | null
  {
    return ScoreStructureCommandValidator.listIndex(index, length, "Track");
  }

  static layerIndex(length: number, index: number): string | null
  {
    return ScoreStructureCommandValidator.listIndex(index, length, "Layer");
  }

  static renameSection(command: Extract<ScoreCommand, { kind: "renameSection" }>): string | null
  {
    return ScoreValueValidator.identifier(command.from, "Section name", ScoreValueValidator.SECTION_NAME)
      ?? ScoreValueValidator.identifier(command.to, "Section name", ScoreValueValidator.SECTION_NAME);
  }

  static setHeader(command: Extract<ScoreCommand, { kind: "setHeader" }>): string | null
  {
    return ScoreStructureCommandValidator.headerValues(command);
  }

  static setSection(command: Extract<ScoreCommand, { kind: "setSection" }>): string | null
  {
    return ScoreValueValidator.identifier(command.section, "Section name", ScoreValueValidator.SECTION_NAME)
      ?? ScoreStructureCommandValidator.headerValues(command);
  }

  static setMix(score: Score, command: Extract<ScoreCommand, { kind: "setMix" }>): string | null
  {
    const isTrack = score.tracks.some((track) => track.name === command.track) || score.layers.some((layer) => layer.name === command.track);

    if (!isTrack) {
      return `Mix track \`${command.track}\` is not a track or layer.`;
    }

    const problem = ScoreValueValidator.params(command.params, "mix");

    if (problem !== null) {
      return problem;
    }

    for (const [key, value] of Object.entries(command.params)) {
      const words = MIX_SWITCHES[key];

      if (words !== undefined) {
        if (!words.includes(String(value))) {
          return `Mix parameter \`${key}\` must be one of ${words.join(", ")}.`;
        }

        continue;
      }

      const range = MIX_RANGES[key];

      if (range === undefined) {
        return `Unknown mix parameter \`${key}\` (allowed: ${[...Object.keys(MIX_RANGES), ...Object.keys(MIX_SWITCHES)].join(", ")}).`;
      }

      const number = typeof value === "number" ? value : Number.parseFloat(value);

      if (!Number.isFinite(number)) {
        return `Mix parameter \`${key}\` must be a number.`;
      }

      if (number < range[0] || number > range[1]) {
        return `Mix parameter \`${key}\` must be within ${range[0]}..${range[1]}, got ${number}.`;
      }
    }

    return null;
  }

  static adjustMix(score: Score, command: Extract<ScoreCommand, { kind: "adjustMix" }>): string | null
  {
    const isTrack = score.tracks.some((track) => track.name === command.track) || score.layers.some((layer) => layer.name === command.track);

    if (!isTrack) {
      return `Mix track \`${command.track}\` is not a track or layer.`;
    }

    for (const [key, delta] of Object.entries(command.deltas)) {
      const range = MIX_RANGES[key];

      if (range === undefined) {
        return `Unknown mix parameter \`${key}\` (allowed: ${Object.keys(MIX_RANGES).join(", ")}).`;
      }

      if (!Number.isFinite(delta)) {
        return `Mix parameter \`${key}\` delta must be a finite number.`;
      }

      if (Math.abs(delta) > range[1] - range[0]) {
        return `Mix parameter \`${key}\` delta must be within ±${range[1] - range[0]}.`;
      }
    }

    return Object.keys(command.deltas).length === 0 ? "Mix intent needs at least one parameter delta." : null;
  }

  static removeMix(score: Score, track: string): string | null
  {
    return score.mix.some((entry) => entry.track === track) ? null : `No \`mix\` entry for \`${track}\`.`;
  }

  static setMaster(command: Extract<ScoreCommand, { kind: "setMaster" }>): string | null
  {
    return ScoreValueValidator.params(command.params, "master");
  }

  static setReference(command: Extract<ScoreCommand, { kind: "setReference" }>): string | null
  {
    const { name, asset, lufs, lra, crestDb, width, bandsDb } = command.reference;
    const diagnostics: ScoreDiagnostic[] = [];
    const assetField = asset === null ? "" : ` asset=${asset}`;

    ScoreReferenceParser.parse(`reference ${name}${assetField} lufs=${lufs} lra=${lra} crest=${crestDb} width=${width} bands=${bandsDb.join(",")}`, 0, [], diagnostics);

    return diagnostics[0]?.message ?? null;
  }

  private static listIndex(index: number, length: number, label: string): string | null
  {
    const max = length - 1;

    return Number.isInteger(index) && index >= 0 && index <= max ? null : `${label} index must be a whole number between 0 and ${max}.`;
  }
}
