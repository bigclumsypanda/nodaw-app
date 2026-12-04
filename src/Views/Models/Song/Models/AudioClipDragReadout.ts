import type { AudioClipDragLimits } from "../Interfaces/AudioClipDragLimits";
import type { AudioClipDragMode } from "../Types/AudioClipDragMode";

export class AudioClipDragReadout
{
  static of(mode: AudioClipDragMode, value: number, limits: AudioClipDragLimits): { readonly key: string; readonly values: Readonly<Record<string, string | number>> }
  {
    const { audio, length } = limits;
    const position = (audio.at - 1) * audio.beats + audio.beat - 1 + value;

    switch (mode) {
      case "move":
        return { key: "move", values: { bar: Math.floor(position / audio.beats) + 1, beat: (position % audio.beats) + 1 } };
      case "trimStart":
        return AudioClipDragReadout.trim(value, limits);
      case "resize":
        return AudioClipDragReadout.length(length + value, limits);
      case "slip":
        return AudioClipDragReadout.slip(value, limits);
      case "fadeIn":
        return { key: "fadeIn", values: { ms: value } };
      case "fadeOut":
        return { key: "fadeOut", values: { ms: value } };
      case "gain":
        return { key: "gain", values: { value: value > 0 ? `+${value}` : value } };
    }
  }

  private static length(count: number, limits: AudioClipDragLimits): { readonly key: string; readonly values: Readonly<Record<string, string | number>> }
  {
    const { audio } = limits;

    if (audio.offset !== null) {
      return { key: "length", values: { count } };
    }

    return { key: "lengthTake", values: { count, from: audio.from, to: audio.from + count - 1 } };
  }

  private static trim(value: number, limits: AudioClipDragLimits): { readonly key: string; readonly values: Readonly<Record<string, string | number>> }
  {
    const { audio } = limits;

    if (audio.offset !== null) {
      return { key: "start", values: { bar: audio.at + value } };
    }

    return { key: "trimTake", values: { bar: audio.at + value, from: audio.from + value, to: audio.from + audio.bars - 1 } };
  }

  private static slip(value: number, limits: AudioClipDragLimits): { readonly key: string; readonly values: Readonly<Record<string, string | number>> }
  {
    const { audio } = limits;

    if (audio.offset === null) {
      return { key: "takeBars", values: { from: audio.from - value, to: audio.from - value + audio.bars - 1 } };
    }

    return { key: "offset", values: { seconds: Math.max(0, Math.round((audio.offset - value * (limits.barSeconds ?? 0)) * 100) / 100) } };
  }
}
