import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";

export class SongPlayheadMath
{
  static toX(position: number, parts: readonly PlaybackFormPart[], widths: readonly number[]): number | null
  {
    const first = parts[0];
    const last = parts[parts.length - 1];

    if (first === undefined || last === undefined || widths.length === 0) {
      return null;
    }

    if (position < first.startFrame) {
      return 0;
    }

    if (position >= last.endFrame) {
      return SongPlayheadMath.sum(widths);
    }

    const index = parts.findIndex((part) => position >= part.startFrame && position < part.endFrame);
    const part = parts[index];
    const width = widths[index];

    if (part === undefined || width === undefined) {
      return null;
    }

    const fraction = (position - part.startFrame) / Math.max(part.endFrame - part.startFrame, 1);

    return SongPlayheadMath.sum(widths.slice(0, index)) + fraction * width;
  }

  static toFrame(x: number, parts: readonly PlaybackFormPart[], widths: readonly number[]): number | null
  {
    const first = parts[0];
    const last = parts[parts.length - 1];

    if (first === undefined || last === undefined || widths.length === 0) {
      return null;
    }

    if (x <= 0) {
      return first.startFrame;
    }

    let left = 0;

    for (const [index, part] of parts.entries()) {
      const width = widths[index] ?? 0;

      if (x < left + width) {
        const fraction = (x - left) / Math.max(width, 1);

        return Math.round(part.startFrame + fraction * (part.endFrame - part.startFrame));
      }

      left += width;
    }

    return last.endFrame;
  }

  private static sum(widths: readonly number[]): number
  {
    return widths.reduce((total, width) => total + width, 0);
  }
}
