import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";

import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import { AgentSoundEffects } from "./AgentSoundEffects";
import type { MusicToolContext } from "./MusicToolContext";
import { SfxRecipeResolver } from "./SfxRecipeResolver";
import { SfxVariantPlanner } from "./SfxVariantPlanner";

export class SoundEffectExport
{
  static async render(
    context: MusicToolContext,
    analysis: AnalysisPort,
    request: { readonly sound: string; readonly format: string; readonly signal: AbortSignal | undefined },
  ): Promise<NoDawToolOutcome>
  {
    await AgentSoundEffects.place(context, request.sound).catch(() => false);

    const resolved = SfxRecipeResolver.resolve(request.sound, context.soundTexts());

    if (!resolved.ok) {
      return { ok: false, error: resolved.error };
    }

    const planned = SfxVariantPlanner.plans(resolved.text, 1, 1, context.sfxSources());
    const plan = planned.ok ? planned.plans[0] : undefined;

    if (plan === undefined) {
      return { ok: false, error: planned.ok ? `\`${request.sound}\` renders nothing` : planned.error };
    }

    try {
      const rendered = await analysis.renderSong({ plan, format: request.format === "wav16" ? "wav16" : "ogg" }, request.signal);
      const milliseconds = Math.round((rendered.frames / 48_000) * 1000);

      return {
        ok: true,
        summary: `Exported ${request.sound}: ${rendered.format}, ${milliseconds} ms, ${(rendered.bytes / 1024).toFixed(0)} KiB.`,
        data: {
          sound: request.sound,
          format: rendered.format,
          bytes: rendered.bytes,
          frames: rendered.frames,
          truePeakDb: rendered.truePeakDb,
          audio: { mediaType: rendered.mimeType, dataBase64: rendered.dataBase64 },
        },
      };
    } catch (error) {
      return { ok: false, error: `export failed: ${String(error instanceof Error ? error.message : error).slice(0, 200)}` };
    }
  }
}
