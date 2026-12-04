import { useCallback, useEffect, useMemo, useState } from "react";

import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { TakeStem } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { TakeSketch } from "@/Domain/Music/Takes/Interfaces/TakeSketch";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { TakeAudioPlayer } from "@/Views/Lib/Audio/TakeAudioPlayer";
import type { WorkspaceTakeServices } from "@/Views/Models/Files/Interfaces/WorkspaceTakeServices";

import { useTakeAnalysisState } from "./useTakeAnalysisState";

export type TakeSource = "mix" | Exclude<TakeStem, "vocals.clean">;

const POSITION_TICK_MS = 100;

export function useTakePreview(file: WorkspaceFile, takes: WorkspaceTakeServices)
{
  const state = useTakeAnalysisState(takes.analyses, file.sha256);
  const clean = useTakeAnalysisState(takes.analyses, file.sha256, "clean-vocals");
  const player = useMemo(() => new TakeAudioPlayer(), []);
  const [sketch, setSketch] = useState<TakeSketch | null>(null);
  const [analysis, setAnalysis] = useState<SongAnalysis | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [source, setSource] = useState<TakeSource>("mix");
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const ready = state.status.state === "ready";
  const revision = takes.analyses.revision(file.sha256);
  const vocalKey = `vocals:${analysis?.stems.vocalsClean.map((region) => region.sha256).join(",") ?? ""}`;

  useEffect(() => () => player.dispose(), [player]);

  useEffect(() =>
    player.subscribe(() => {
      setPlaying(player.playing);
      setPosition(player.position());
    }), [player]);

  useEffect(() => {
    if (!playing) {
      return;
    }

    const timer = window.setInterval(() => setPosition(player.position()), POSITION_TICK_MS);

    return () => window.clearInterval(timer);
  }, [player, playing]);

  useEffect(() => {
    if (!ready) {
      return;
    }

    let live = true;

    Promise.all([takes.cards.sketch(file), takes.analyses.analysis(file.sha256)]).then(([nextSketch, nextAnalysis]) => {
      if (live) {
        setSketch(nextSketch);
        setAnalysis(nextAnalysis);
        setFailure(null);
      }
    }, (error: unknown) => live && setFailure(error instanceof Error ? error.message : String(error)));

    return () => {
      live = false;
    };
  }, [file, ready, revision, takes]);

  const load = useCallback((which: TakeSource) => (): Promise<Uint8Array> => (which === "mix" ? takes.readBytes(file) : takes.audio.stemAudio(file.sha256, which)), [file, takes]);
  const key = useCallback((which: TakeSource): string => (which === "vocals" ? vocalKey : which), [vocalKey]);
  const report = (error: unknown): void => setFailure(error instanceof Error ? error.message : String(error));

  useEffect(() => {
    if (source === "vocals" && player.playing) {
      player.play(vocalKey, load("vocals")).catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vocalKey]);

  return {
    state,
    clean,
    sketch,
    analysis,
    failure,
    source,
    playing,
    position,
    toggle: (): void => {
      if (player.playing) {
        player.pause();

        return;
      }

      player.play(key(source), load(source)).catch(report);
    },
    playFrom: (seconds: number): void => {
      player.play(key(source), load(source), seconds).catch(report);
    },
    seek: (seconds: number): void => {
      setPosition(seconds);
      player.seek(seconds, load(source)).catch(report);
    },
    solo: (next: TakeSource): void => {
      setSource(next);

      if (player.playing) {
        player.play(key(next), load(next)).catch(report);
      }
    },
  };
}
