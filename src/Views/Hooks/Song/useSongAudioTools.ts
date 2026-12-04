import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { AUDIO_TOOLS } from "@/Views/Models/Song/Config/AudioToolsConfig";
import type { SongAudioToolsView } from "@/Views/Models/Song/Interfaces/SongAudioToolsView";
import { AudioClipActions } from "@/Views/Models/Song/Models/AudioClipActions";
import { AudioClipOccurrence } from "@/Views/Models/Song/Models/AudioClipOccurrence";
import { AudioClipPlayedPitch } from "@/Views/Models/Song/Models/AudioClipPlayedPitch";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongBoardTrackCells } from "@/Views/Models/Song/Models/SongBoardTrackCells";
import type { AudioEditTool } from "@/Views/Models/Song/Types/AudioEditTool";
import type { AudioSnap } from "@/Views/Models/Song/Types/AudioSnap";
import type { AudioToolCommand } from "@/Views/Models/Song/Types/AudioToolCommand";
import type { SongAudioClip } from "@/Views/Models/Song/Types/SongAudioClip";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import type { AudioToolState } from "@/Views/Providers/AudioTool/Interfaces/AudioToolState";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useTakeClips } from "@/Views/Providers/TakeClips/take-clips-context";

export function useSongAudioTools({ score, performed, parts, selection, column, telemetry, run, onNote }: {
  readonly score: Score;
  readonly performed: PerformedScore | null;
  readonly parts: readonly PlaybackFormPart[];
  readonly selection: SongSelection;
  readonly column: number | null;
  readonly telemetry: PlaybackTelemetryStore;
  readonly run: (commands: readonly ScoreCommand[]) => boolean;
  readonly onNote: Dispatch<SetStateAction<string | null>>;
}): {
  readonly board: AudioToolState;
  readonly view: SongAudioToolsView | null;
  readonly shortcut: (command: AudioToolCommand) => boolean;
}
{
  const { t } = useTranslation("home");
  const lock = useEditLock();
  const takes = useTakeClips();
  const [tool, setTool] = useState<AudioEditTool>("move");
  const [snap, setSnap] = useState<AudioSnap>("bar");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const track = selection.track;
  const audioTrack = track !== null && score.tracks.some((candidate) => candidate.name === track && candidate.take !== null);
  const context = useMemo<AudioToolState>(() => ({ tool, snap, track: audioTrack ? track : null }), [audioTrack, snap, tool, track]);
  const board = useMemo(() => (audioTrack ? SongBoardTrackCells.of(score, performed, track) : null), [audioTrack, score, performed, track]);
  const cell = selection.cell?.track === track ? selection.cell : null;
  const clip = cell === null ? null : AudioClipOccurrence.clip(score, cell);

  const splitAt = useCallback(
    (frame: number, pitch?: (audio: SongAudioClip) => number | null) => (board === null || cell === null ? null : AudioClipActions.split(score, board, cell, parts, frame, pitch)),
    [board, cell, parts, score],
  );

  const subscribe = useCallback((listener: () => void) => telemetry.subscribe(listener), [telemetry]);
  const splitReady = useSyncExternalStore(subscribe, () => splitAt(telemetry.position()) !== null);

  useEffect(() => () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
    }
  }, []);

  if (!audioTrack || board === null) {
    return { board: context, view: null, shortcut: () => false };
  }

  const say = (message: string): void => {
    onNote(message);

    if (timer.current !== null) {
      clearTimeout(timer.current);
    }

    timer.current = setTimeout(() => onNote((current) => (current === message ? null : current)), AUDIO_TOOLS.noteMs);
  };

  const act = (commands: readonly ScoreCommand[] | null, refused: string): void => {
    if (lock.locked) {
      say(t(lock.agent ? "editLock.agentHint" : "editLock.playbackHint"));
    } else if (commands === null) {
      say(refused);
    } else {
      run(commands);
    }
  };

  const onSplit = (): void => {
    if (cell !== null) {
      act(splitAt(telemetry.position(), (audio) => AudioClipPlayedPitch.semitones(takes?.clips ?? null, audio)), t("bootstrap.audioTools.splitRefused"));
    }
  };

  const onDuplicate = (): void => {
    if (cell !== null) {
      act(AudioClipActions.duplicate(score, board, cell, column), t("bootstrap.audioTools.duplicateRefused"));
    }
  };

  const onMute = (): void => {
    if (cell !== null) {
      act(AudioClipActions.mute(score, cell), t("bootstrap.audioTools.muteRefused"));
    }
  };

  const shortcut = (command: AudioToolCommand): boolean => {
    const actions = { split: onSplit, repeat: onDuplicate, mute: onMute };

    if (command === "split" || command === "repeat" || command === "mute") {
      actions[command]();
    } else {
      setTool(command);
    }

    return true;
  };

  return {
    board: context,
    shortcut,
    view: {
      tool,
      onTool: setTool,
      snap,
      onSnap: setSnap,
      clip: cell === null || clip === null ? null : { ...AudioClipActions.state(score, board, cell, clip, column), splitReady },
      onSplit,
      onDuplicate,
      onMute,
    },
  };
}
