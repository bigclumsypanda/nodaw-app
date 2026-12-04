import { ExportLoudnessTarget } from "@/Application/Audio/Models/ExportLoudnessTarget";
import { PlaybackFormParts } from "@/Application/Audio/Models/PlaybackFormParts";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ProjectStamp } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectStamp";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";

import {
  DEFAULT_EXPORT_TOOL_FORMAT,
  EXPORT_TOOL_FORMATS,
  EXPORT_TOOL_MAX_MIB,
  EXPORT_TOOL_PRUNED_STEM_RETRIES,
  EXPORT_TOOL_SONG_MIB,
  EXPORT_TOOL_SONG_MINUTES,
  MUSIC_TOOL_SONG_CHANGED,
} from "../../Config/ExportToolConfig";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { SoundEffectExport } from "../../Models/SoundEffectExport";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class ExportTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "export",
    description: `Render a section loop to a finished audio asset and return it to the client (${EXPORT_TOOL_FORMATS.join("/")}, loop metadata included, up to ${EXPORT_TOOL_MAX_MIB} MiB). `
      + "Pass the section address (`section`, optional `occurrence`/`variant`); the asset is mastered to the score's loudness target unless `targetLufs` is given. "
      + `\`mode: "song"\` returns the whole active song as mastered instead (Ogg up to ${EXPORT_TOOL_SONG_MINUTES} minutes, WAV up to ${EXPORT_TOOL_SONG_MIB} MiB; switch songs with \`songs\`). `
      + '`mode: "sound"` with `sound` returns one sound effect rendered alone as a one-shot: `sfx/<name>`, a variant `sfx/<name>@<seed>:<n>`, a generated clip or a built-in.',
    inputSchema: AgentToolValidation.objectSchema({
      mode: { type: "string", enum: ["section", "song", "sound"], description: "section (default): a section loop; song: the whole active song as mastered; sound: one sound effect alone." },
      sound: { type: "string", description: "With mode sound: the effect, e.g. `sfx/door-slam@7:2` (find_sounds role=fx lists the user's effects)." },
      section: { type: "string", description: "Section name, e.g. `A`." },
      occurrence: { type: "integer", minimum: 1, description: "Occurrence number (default 1)." },
      variant: { type: "string", description: "Variant name, when the occurrence has one." },
      format: { type: "string", enum: [...EXPORT_TOOL_FORMATS], description: `Audio format (default ${DEFAULT_EXPORT_TOOL_FORMAT}).` },
      targetLufs: { type: "number", minimum: -24, maximum: -6, description: "Integrated loudness target; omit to use the score's loudness target (a manual `master loudness=` is kept)." },
    }),
    validateFields: (input) => {
      const mode = input["mode"];

      if (mode !== undefined && mode !== "section" && mode !== "song" && mode !== "sound") {
        return "mode must be section, song or sound";
      }

      const soundError = MusicToolInput.string(input, "sound", "sound", { required: mode === "sound", max: 160 });

      if (soundError !== null) {
        return soundError;
      }

      const sectionError = MusicToolInput.string(input, "section", "section", { required: mode !== "song" && mode !== "sound", max: 64 });

      if (sectionError !== null) {
        return sectionError;
      }

      const occurrenceError = MusicToolInput.number(input, "occurrence", "occurrence", { min: 1, integer: true });

      if (occurrenceError !== null) {
        return occurrenceError;
      }

      const variantError = MusicToolInput.string(input, "variant", "variant", { max: 64 });

      if (variantError !== null) {
        return variantError;
      }

      const targetError = MusicToolInput.number(input, "targetLufs", "targetLufs", { min: -24, max: -6 });

      if (targetError !== null) {
        return targetError;
      }

      const format = input["format"];

      if (format !== undefined && (typeof format !== "string" || !EXPORT_TOOL_FORMATS.includes(format))) {
        return `format must be one of ${EXPORT_TOOL_FORMATS.join(", ")}`;
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...ExportTool.definition,
      handle: async (input, handler) => {
        const validation = ExportTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        return ExportTool.render(context, input, handler.signal);
      },
    };
  }

  static async render(context: MusicToolContext, input: Readonly<Record<string, unknown>>, signal: AbortSignal | undefined): Promise<NoDawToolOutcome>
  {
    const analysis = context.analysisPort();

    if (analysis === undefined) {
      return { ok: false, error: "export needs the native audio runtime; rendering is unavailable in dev:web." };
    }

    if (input["mode"] === "sound") {
      const format = typeof input["format"] === "string" ? input["format"] : DEFAULT_EXPORT_TOOL_FORMAT;

      return SoundEffectExport.render(context, analysis, { sound: String(input["sound"]), format, signal });
    }

    const stamp = context.compiler.stamp();
    let outcome = await ExportTool.export(context, analysis, { input, signal, stamp });

    for (let attempt = 0; attempt < EXPORT_TOOL_PRUNED_STEM_RETRIES && !outcome.ok && context.compiler.forgetMissingPrepared(outcome.error); attempt += 1) {
      outcome = await ExportTool.export(context, analysis, { input, signal, stamp });
    }

    return context.compiler.isCurrent(stamp) ? outcome : { ok: false, error: MUSIC_TOOL_SONG_CHANGED };
  }

  private static async export(
    context: MusicToolContext,
    analysis: AnalysisPort,
    call: { readonly input: Readonly<Record<string, unknown>>; readonly signal: AbortSignal | undefined; readonly stamp: ProjectStamp },
  ): Promise<NoDawToolOutcome>
  {
    const { input, signal } = call;
    const compilation = await context.mixedCompilation(signal, call.stamp);

    if (!compilation.ok) {
      return { ok: false, error: compilation.error };
    }

    const format = typeof input["format"] === "string" ? input["format"] : DEFAULT_EXPORT_TOOL_FORMAT;

    if (input["mode"] === "song") {
      const tags = await context.songs.activeTags();

      return context.compiler.isCurrent(call.stamp) ? ExportTool.song(analysis, compilation.plan, format, tags, signal) : { ok: false, error: MUSIC_TOOL_SONG_CHANGED };
    }

    const section = String(input["section"]);
    const occurrence = typeof input["occurrence"] === "number" ? input["occurrence"] : 1;
    const variant = typeof input["variant"] === "string" ? input["variant"] : null;
    const requestedTarget = typeof input["targetLufs"] === "number" ? input["targetLufs"] : undefined;
    const targetLufs = requestedTarget ?? ExportLoudnessTarget.loudnessTargetLufs(compilation.score, compilation.score.master["target"] ?? null);
    const parts = PlaybackFormParts.build(compilation.score, compilation.performed);

    const part = parts.find((candidate) => candidate.section === section && candidate.occurrence === occurrence && (candidate.variant ?? null) === variant);

    if (part === undefined) {
      const available = parts.map((candidate) => candidate.label).join(", ");

      return { ok: false, error: `section \`${section}#${occurrence}${variant === null ? "" : `/${variant}`}\` is not in the form; available: ${available}` };
    }

    try {
      const rendered = await analysis.renderExport({
        plan: compilation.plan,
        fromFrame: part.startFrame,
        periodFrames: part.endFrame - part.startFrame,
        format,
        ...(targetLufs === undefined ? {} : { targetLufs }),
      });

      const lufs = rendered.integratedLufs === null ? "silent" : `${rendered.integratedLufs.toFixed(1)} LUFS`;
      const peak = rendered.truePeakDb === null ? "–" : `${rendered.truePeakDb.toFixed(2)} dBTP`;

      return {
        ok: true,
        summary: `Exported ${part.label}: ${rendered.format}, ${(rendered.bytes / 1024).toFixed(0)} KiB, ${lufs}, ${peak} (${rendered.policy}).`,
        data: {
          section: part.label,
          format: rendered.format,
          bytes: rendered.bytes,
          frames: rendered.frames,
          integratedLufs: rendered.integratedLufs,
          truePeakDb: rendered.truePeakDb,
          steadyState: rendered.steadyState,
          policy: rendered.policy,
          audio: { mediaType: rendered.mimeType, dataBase64: rendered.dataBase64 },
        },
      };
    } catch (error) {
      return { ok: false, error: `export failed: ${String(error instanceof Error ? error.message : error).slice(0, 200)}` };
    }
  }

  private static async song(analysis: AnalysisPort, plan: RenderPlan, format: string, tags: SongTagValues, signal: AbortSignal | undefined): Promise<NoDawToolOutcome>
  {
    try {
      const rendered = await analysis.renderSong({ plan, format: format === "wav16" ? "wav16" : "ogg", tags }, signal);
      const lufs = rendered.integratedLufs === null ? "silent" : `${rendered.integratedLufs.toFixed(1)} LUFS`;
      const seconds = Math.round(rendered.frames / 48_000);

      return {
        ok: true,
        summary: `Exported the whole song: ${rendered.format}, ${seconds} s, ${(rendered.bytes / 1024).toFixed(0)} KiB, ${lufs}.`,
        data: {
          song: true,
          format: rendered.format,
          bytes: rendered.bytes,
          frames: rendered.frames,
          integratedLufs: rendered.integratedLufs,
          truePeakDb: rendered.truePeakDb,
          audio: { mediaType: rendered.mimeType, dataBase64: rendered.dataBase64 },
        },
      };
    } catch (error) {
      return { ok: false, error: `export failed: ${String(error instanceof Error ? error.message : error).slice(0, 200)}` };
    }
  }
}
