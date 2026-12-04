import type { AudioClipDragMode } from "../Types/AudioClipDragMode";
import type { SongPixelBox as Box } from "../Types/SongPixelBox";

export class AudioClipPieceLayout
{
  static of(input: {
    readonly mode: AudioClipDragMode | null;
    readonly value: number;
    readonly start: number;
    readonly bars: number;
    readonly begin: number;
    readonly shown: number;
    readonly barPixels: number;
    readonly inset: { readonly left: number; readonly right: number };
    readonly waveInset: { readonly left: number; readonly right: number };
  }): {
    readonly original: Box;
    readonly box: Box;
    readonly wave: Readonly<Record<string, string | number>> | undefined;
    readonly extension: Box | null;
    readonly anchor: number;
    readonly ghost: boolean;
  }
  {
    const { mode, barPixels, inset, waveInset } = input;
    const original = { left: input.start * barPixels + inset.left, width: Math.max(0, input.bars * barPixels - inset.left - inset.right) };
    const box = { left: input.begin * barPixels + inset.left, width: Math.max(input.shown > 0 ? 2 : 0, input.shown * barPixels - inset.left - inset.right) };
    const reshaping = mode === "trimStart" || mode === "resize";

    return {
      original,
      box,
      wave: AudioClipPieceLayout.wave(mode, input.value, barPixels, reshaping ? { original, box, waveInset } : null),
      extension: mode === "resize" && box.width > original.width ? { left: original.left + original.width - box.left, width: box.width - original.width } : null,
      anchor: AudioClipPieceLayout.anchor(mode, box),
      ghost: mode === "move" || reshaping,
    };
  }

  private static wave(
    mode: AudioClipDragMode | null,
    value: number,
    barPixels: number,
    reshaped: { readonly original: Box; readonly box: Box; readonly waveInset: { readonly left: number; readonly right: number } } | null,
  ): Readonly<Record<string, string | number>> | undefined
  {
    if (reshaped !== null) {
      const { original, box, waveInset } = reshaped;

      return { left: original.left - box.left + waveInset.left, width: Math.max(0, original.width - waveInset.left - waveInset.right), right: "auto" };
    }

    return mode === "slip" ? { transform: `translateX(${value * barPixels}px)` } : undefined;
  }

  private static anchor(mode: AudioClipDragMode | null, box: Box): number
  {
    if (mode === "trimStart") {
      return box.left;
    }

    return mode === "resize" ? box.left + box.width : box.left + box.width / 2;
  }
}
