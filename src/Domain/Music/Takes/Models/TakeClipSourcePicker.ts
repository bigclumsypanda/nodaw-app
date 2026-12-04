import { TAKE_CLIP } from "../Config/TakeClipConfig";
import type { TakeClipInput } from "../Interfaces/TakeClipInput";
import type { TakeCleanVocal } from "../Types/TakeCleanVocal";
import type { TakeClipSource } from "../Types/TakeClipSource";

export class TakeClipSourcePicker
{
  static pick(input: Pick<TakeClipInput, "take" | "stem" | "params">, span: { readonly start: number; readonly end: number }): TakeClipSource
  {
    const nothing: TakeClipSource = { file: null, sha256: null, fileStart: 0, separation: "fast", clean: null, missing: true };

    if (input.stem === TAKE_CLIP.originalStem) {
      return { ...nothing, file: TAKE_CLIP.originalStem, sha256: input.take.sha256, missing: false };
    }

    const separation = input.params["separation"] ?? "auto";
    const fast = input.take.stems[input.stem] ?? null;
    const played: TakeClipSource = fast === null ? nothing : { ...nothing, file: `${input.stem}.flac`, sha256: fast, missing: false };

    if (input.stem !== "vocals" || separation === "fast") {
      return played;
    }

    const region = input.take.cleanVocals.find((candidate) => candidate.start <= span.start + 1e-3 && candidate.end >= span.end - 1e-3);

    if (region !== undefined) {
      return { file: TakeClipSourcePicker.cleanFile(region), sha256: region.sha256, fileStart: region.start, separation: "clean", clean: null, missing: false };
    }

    const clean = { start: Math.max(0, span.start - TAKE_CLIP.cleanMarginSeconds), end: span.end + TAKE_CLIP.cleanMarginSeconds };

    return separation === "clean" ? { file: null, sha256: null, fileStart: 0, separation: "clean", clean, missing: false } : { ...played, clean };
  }

  // Must match the native side's naming (`clean_vocals::file_name`).
  private static cleanFile(region: TakeCleanVocal): string
  {
    return `vocals.clean.${Math.round(region.start * 1000)}-${Math.round(region.end * 1000)}.${region.sha256.slice(0, 8)}.flac`;
  }
}
