import { useEffect, useMemo, useState } from "react";

import { TakeClipRequests } from "@/Application/Audio/Models/TakeClipRequests";
import type { StemPeaks } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { TakeBeatMap } from "@/Domain/Music/Takes/Models/TakeBeatMap";
import { TakeContourLine } from "@/Domain/Music/Takes/Models/TakeContourLine";
import { TakeReading } from "@/Domain/Music/Takes/Models/TakeReading";
import { AUDIO_CLIP_WAVE } from "@/Views/Models/Song/Config/AudioClipConfig";
import { AudioClipWave } from "@/Views/Models/Song/Models/AudioClipWave";
import type { SongAudioPiece } from "@/Views/Models/Song/Types/SongAudioPiece";
import { useTakeClips } from "@/Views/Providers/TakeClips/take-clips-context";

import { useTakeStemWave } from "./useTakeStemWave";

const VOICED_STEMS: ReadonlySet<string> = new Set(["vocals", "original"]);

export function useAudioClipWave(piece: SongAudioPiece): {
  readonly wave: readonly number[] | null;
  readonly loudest: number | null;
  readonly prepared: boolean;
  readonly takeBars: number | null;
  readonly contour: readonly (readonly { readonly x: number; readonly y: number }[])[];
}
{
  const { audio } = piece;
  const context = useTakeClips();
  const [peaks, setPeaks] = useState<{ readonly path: string; readonly peaks: StemPeaks | null } | null>(null);
  const first = Math.floor(piece.before);
  const covered = audio.offset === null ? Math.max(1, Math.min(audio.bars, Math.ceil(piece.before + piece.bars)) - first) : 0;
  const source = useTakeStemWave(audio.file, audio.take.stem, audio.from + first, covered, AUDIO_CLIP_WAVE.points);
  const whole = useTakeStemWave(audio.file, audio.take.stem, audio.from, Math.max(1, audio.bars), AUDIO_CLIP_WAVE.scalePoints);
  const sourceLoudest = useMemo(() => (whole === null ? null : whole.reduce((peak, value) => Math.max(peak, value), 0)), [whole]);
  const take = context?.clips.take(audio.file) ?? null;
  const plan = audio.placed === null ? null : TakeClipRequests.plan(take, audio.take, audio.placed);
  const request = plan === null || take === null ? null : TakeClipRequests.request(take.sha256, plan);
  const path = request === null ? null : (context?.clips.prepared(TakeClipRequests.key(request))?.path ?? null);

  useEffect(() => {
    let current = true;

    if (context !== null && path !== null) {
      void context.clips.waveforms.clip(path, AUDIO_CLIP_WAVE.preparedPoints).then((read) => current && setPeaks({ path, peaks: read }));
    }

    return () => {
      current = false;
    };
  }, [context, path]);

  const read = path !== null && peaks?.path === path ? peaks.peaks : null;
  const seconds = piece.seconds;
  const prepared = useMemo(() => (read === null ? null : AudioClipWave.span(read, seconds)), [read, seconds]);
  const loudest = useMemo(() => (read === null ? null : read.peaks.reduce((peak, value) => Math.max(peak, value), 0)), [read]);
  const analysis = take?.analysis ?? null;
  const metadata = take?.metadata ?? null;
  const takeBars = useMemo(() => (analysis === null ? null : TakeReading.of(analysis, metadata).analysis.bars.length), [analysis, metadata]);

  const contour = useMemo(() => {
    const planned = audio.placed === null || !VOICED_STEMS.has(audio.take.stem) ? null : TakeClipRequests.plan(take, audio.take, audio.placed);

    if (analysis === null || planned === null || !planned.ok) {
      return [];
    }

    const first = planned.sourceBeats[0] ?? 0;
    const last = planned.sourceBeats.at(-1) ?? first;

    return TakeContourLine.segments(
      analysis,
      seconds ?? { start: 0, end: planned.playSeconds },
      (time) => (time < first || time > last ? null : TakeBeatMap.along(planned.sourceBeats, planned.targetBeats, time)),
    );
  }, [analysis, audio, take, seconds]);

  return prepared === null ? { wave: source, loudest: sourceLoudest, prepared: false, takeBars, contour } : { wave: prepared, loudest, prepared: true, takeBars, contour };
}
