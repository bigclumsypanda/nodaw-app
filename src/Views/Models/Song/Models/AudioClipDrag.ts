import { AUDIO_CLIP_DRAG } from "../Config/AudioClipDragConfig";
import type { AudioClipDragLimits } from "../Interfaces/AudioClipDragLimits";
import type { AudioClipDragMode } from "../Types/AudioClipDragMode";
import type { SongAudioPiece } from "../Types/SongAudioPiece";

export class AudioClipDrag
{
  // Units per mode: beats for a move, bars for trim, stretch and slip, ms for fades, dB for gain.
  static clamp(mode: AudioClipDragMode, value: number, limits: AudioClipDragLimits): number
  {
    const { audio, takeBars, length } = limits;
    const asIs = audio.offset !== null;

    if (asIs && (mode === "trimStart" || mode === "slip") && (limits.barSeconds === null || limits.barSeconds <= 0)) {
      return 0;
    }

    switch (mode) {
      case "move": {
        const position = AudioClipDrag.position(audio);

        if (limits.snap === "bar") {
          return AudioClipDrag.within(value, (1 - audio.at) * audio.beats, (audio.sectionBars - audio.at) * audio.beats);
        }

        return AudioClipDrag.within(value, -position, audio.sectionBars * audio.beats - 1 - position);
      }

      case "trimStart":
        return AudioClipDrag.within(value, Math.max(1 - audio.at, asIs ? -AudioClipDrag.offsetBars(limits) : 1 - audio.from), Math.min(audio.sectionBars - audio.at, length - 1));
      case "resize":
        return AudioClipDrag.within(
          value,
          1 - length,
          takeBars === null || asIs ? AUDIO_CLIP_DRAG.maxBars - length : Math.min(takeBars - audio.from + 1 - audio.bars, AUDIO_CLIP_DRAG.maxBars - length),
        );
      case "slip":
        return asIs ? Math.min(value, AudioClipDrag.offsetBars(limits)) : AudioClipDrag.within(value, takeBars === null ? -Infinity : audio.from + audio.bars - 1 - takeBars, audio.from - 1);
      case "fadeIn":
      case "fadeOut":
        return AudioClipDrag.round(AudioClipDrag.within(value, 0, AUDIO_CLIP_DRAG.maxFadeMs), AUDIO_CLIP_DRAG.fadeStepMs);
      case "gain":
        return AudioClipDrag.round(AudioClipDrag.within(value, AUDIO_CLIP_DRAG.minGainDb, AUDIO_CLIP_DRAG.maxGainDb), AUDIO_CLIP_DRAG.gainStepDb);
    }
  }

  static params(mode: AudioClipDragMode, value: number, limits: AudioClipDragLimits): { readonly params: Readonly<Record<string, number>>; readonly remove: readonly string[] } | null
  {
    const { audio, length } = limits;
    const unchanged = { move: 0, trimStart: 0, resize: 0, slip: 0, fadeIn: audio.fadeIn, fadeOut: audio.fadeOut, gain: audio.gain }[mode];

    if (value === unchanged) {
      return null;
    }

    switch (mode) {
      case "move": {
        const position = AudioClipDrag.position(audio) + value;
        const beat = (position % audio.beats) + 1;

        return { params: { at: Math.floor(position / audio.beats) + 1, ...(beat === 1 ? {} : { beat }) }, remove: beat === 1 ? ["beat"] : [] };
      }

      case "trimStart":
        return { params: { at: audio.at + value, ...AudioClipDrag.trimmed(value, limits) }, remove: [] };
      case "resize":
        return { params: { bars: length + value }, remove: [] };
      case "slip":
        return audio.offset === null ? { params: { from: audio.from - value }, remove: [] } : { params: { offset: Math.max(0, audio.offset - AudioClipDrag.seconds(value, limits)) }, remove: [] };
      case "fadeIn":
        return { params: { fadein: value }, remove: [] };
      case "fadeOut":
        return { params: { fadeout: value }, remove: [] };
      case "gain":
        return value === 0 ? { params: {}, remove: ["gain"] } : { params: { gain: value }, remove: [] };
    }
  }

  private static position(audio: AudioClipDragLimits["audio"]): number
  {
    return (audio.at - 1) * audio.beats + audio.beat - 1;
  }

  static barSeconds(piece: SongAudioPiece): number | null
  {
    if (piece.seconds !== null && piece.bars > 0) {
      return (piece.seconds.end - piece.seconds.start) / piece.bars;
    }

    const placed = piece.audio.placed;

    return placed === null ? null : (placed.meterNum * (4 / placed.meterDen) * 60) / placed.tempo;
  }

  private static trimmed(bars: number, limits: AudioClipDragLimits): Readonly<Record<string, number>>
  {
    const { audio, length } = limits;

    if (audio.offset === null) {
      return { from: audio.from + bars, bars: audio.bars - bars };
    }

    const offset = Math.max(0, audio.offset + AudioClipDrag.seconds(bars, limits));

    return audio.songBars === null ? { offset } : { offset, bars: length - bars };
  }

  private static seconds(bars: number, limits: AudioClipDragLimits): number
  {
    return Math.round(bars * (limits.barSeconds ?? 0) * 100) / 100;
  }

  private static offsetBars(limits: AudioClipDragLimits): number
  {
    return Math.floor((limits.audio.offset ?? 0) / (limits.barSeconds ?? 1) + 1e-9);
  }

  private static within(value: number, low: number, high: number): number
  {
    return Math.min(Math.max(value, low), high);
  }

  private static round(value: number, step: number): number
  {
    return Math.round(value / step) * step;
  }
}
