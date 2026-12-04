import { useCallback, useEffect, useMemo, useState } from "react";

import { TakeNames } from "@/Application/Projects/Takes/Models/TakeNames";
import type { TakeSection } from "@/Domain/Music/Takes/Interfaces/TakeSection";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { AUDIO_CLIP_WAVE } from "@/Views/Models/Song/Config/AudioClipConfig";
import { AudioClipNormalize } from "@/Views/Models/Song/Models/AudioClipNormalize";
import { AudioClipPanelModel } from "@/Views/Models/Song/Models/AudioClipPanelModel";
import { AudioClipSeparation } from "@/Views/Models/Song/Models/AudioClipSeparation";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import type { AudioClipSeparationView } from "@/Views/Models/Song/Types/AudioClipSeparationView";
import type { AudioClipView } from "@/Views/Models/Song/Types/AudioClipView";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import { useTakeClips } from "@/Views/Providers/TakeClips/take-clips-context";

export interface AudioClipPanelState
{
  readonly view: AudioClipView | null;
  readonly sections: readonly TakeSection[];
  readonly takes: readonly { readonly id: string; readonly name: string }[];
  readonly separation: AudioClipSeparationView;
  readonly edit: (params: Readonly<Record<string, string | number>>, remove?: readonly string[]) => string | null;
  readonly play: (file: string, stem: string) => string | null;
  readonly normalize: () => Promise<string | null>;
  readonly openContent: () => void;
}

export function useAudioClipPanel(score: string, selection: ClipSelection): AudioClipPanelState
{
  const context = useTakeClips();
  const [version, setVersion] = useState(0);
  const [sections, setSections] = useState<readonly TakeSection[]>([]);
  const parsed = SongScoreCache.parse(score);
  const performed = SongScoreCache.expand(score);

  useEffect(() => context?.clips.subscribe(() => setVersion((value) => value + 1)), [context]);
  useEffect(() => context?.takes.subscribe(() => setVersion((value) => value + 1)), [context]);

  const view = useMemo(
    () => (context === null ? null : AudioClipPanelModel.of(parsed, performed, selection, context.clips)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [context, parsed, performed, selection, version],
  );

  const project = context?.files.current() ?? null;
  const file = view === null ? undefined : project?.files.find((candidate) => candidate.id === view.file);
  const revision = file === undefined ? 0 : (context?.takes.revision(file.sha256) ?? 0);

  useEffect(() => {
    let current = true;

    if (context !== null && file !== undefined) {
      context.cards.sketch(file).then((sketch) => current && setSections(sketch.sections), () => undefined);
    }

    return () => {
      current = false;
    };
  }, [context, file, revision]);

  const apply = useCallback((commands: readonly ScoreCommand[]): string | null => {
    const outcome = context?.files.applyScoreTransaction(commands, { source: "user" });

    return outcome === undefined || outcome.ok ? null : outcome.error;
  }, [context]);

  const edit = useCallback(
    (params: Readonly<Record<string, string | number>>, remove: readonly string[] = []): string | null => apply([{ kind: "setClip", address: selection, patch: { params, removeParams: remove } }]),
    [apply, selection],
  );

  const play = useCallback((fileId: string, stem: string): string | null => {
    const chosen = context?.files.current()?.files.find((candidate) => candidate.id === fileId);

    if (chosen === undefined || view === null) {
      return null;
    }

    const { name, command } = TakeNames.declare(SongScoreCache.parse(score), chosen);

    return apply([...(command === null ? [] : [command]), { kind: "setTrack", track: view.track, take: { take: name, stem } }]);
  }, [apply, context, score, view]);

  const normalize = useCallback(async (): Promise<string | null> => {
    const path = view?.preparedPath ?? null;
    const peaks = path === null || context === null ? null : await context.clips.waveforms.clip(path, AUDIO_CLIP_WAVE.preparedPoints);
    const gain = peaks === null ? null : AudioClipNormalize.gain(peaks.peaks);

    return gain === null ? null : edit(gain === 0 ? {} : { gain }, gain === 0 ? ["gain"] : []);
  }, [context, edit, view?.preparedPath]);

  return {
    view,
    normalize,
    sections,
    takes: (project?.files ?? []).filter((candidate) => WorkspaceFiles.isAudio(candidate)).map((candidate) => ({ id: candidate.id, name: candidate.name })),
    separation: AudioClipSeparation.of(file === undefined || context === null ? null : context.takes.cleanState(file.sha256).status, view),
    edit,
    play,
    openContent: context?.openContent ?? (() => undefined),
  };
}
