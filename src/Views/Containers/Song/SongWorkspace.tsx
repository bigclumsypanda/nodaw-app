import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { TrackMixState } from "@/Application/Audio/Interfaces/TrackMixState";
import { ExportLoudnessTarget } from "@/Application/Audio/Models/ExportLoudnessTarget";
import { NotePreview } from "@/Application/Audio/Models/NotePreview";
import { PlaybackFormParts } from "@/Application/Audio/Models/PlaybackFormParts";
import { StudioReadiness } from "@/Application/Audio/Models/StudioReadiness";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { StructuredLoggerFactory } from "@/Application/Diagnostics/Models/StructuredLoggerFactory";
import type { EngineStatus } from "@/Application/Ports/Interfaces/EngineStatus";
import { DEFAULT_AUDIO_PREFERENCE } from "@/Application/Preferences/Config/AudioPreferenceConfig";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { useStableHandlers } from "@/Views/Hooks/App/useStableHandlers";
import { useClipTrackLive } from "@/Views/Hooks/Song/useClipTrackLive";
import { useEngineLoopRestore } from "@/Views/Hooks/Song/useEngineLoopRestore";
import { usePlaybackPlaying } from "@/Views/Hooks/Song/usePlaybackPlaying";
import { useSongAudioTools } from "@/Views/Hooks/Song/useSongAudioTools";
import { useSongBoardCompact } from "@/Views/Hooks/Song/useSongBoardCompact";
import { useSongDrawerTab } from "@/Views/Hooks/Song/useSongDrawerTab";
import { useSongExport } from "@/Views/Hooks/Song/useSongExport";
import { useSongPartSelection } from "@/Views/Hooks/Song/useSongPartSelection";
import { useSongPlaybackLock } from "@/Views/Hooks/Song/useSongPlaybackLock";
import { useSongShortcuts } from "@/Views/Hooks/Song/useSongShortcuts";
import { useSoundAudition } from "@/Views/Hooks/Song/useSoundAudition";
import { useTransportAudition } from "@/Views/Hooks/Song/useTransportAudition";
import { SONG_BOARD_MIN_HEIGHT } from "@/Views/Models/Song/Config/SongDrawerLayoutConfig";
import { EMPTY_SONG_SELECTION, SONG_TRACK_MIX_DEFAULT } from "@/Views/Models/Song/Config/SongSelectionDefaults";
import type { SongWorkspaceProps } from "@/Views/Models/Song/Interfaces/SongWorkspaceProps";
import { SongBoardCommands } from "@/Views/Models/Song/Models/SongBoardCommands";
import { SongDrawerLayout } from "@/Views/Models/Song/Models/SongDrawerLayout";
import { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import { SongExportBlocks } from "@/Views/Models/Song/Models/SongExportBlocks";
import { SongLoopValue } from "@/Views/Models/Song/Models/SongLoopValue";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import { SongSelectionChanges } from "@/Views/Models/Song/Models/SongSelectionChanges";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import type { SongBoardColumn } from "@/Views/Models/Song/Types/SongBoardColumn";
import { AudioToolContext } from "@/Views/Providers/AudioTool/audio-tool-context";
import { useContent } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { NotificationsContext } from "@/Views/Providers/Notifications/notifications-context";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";
import { RenderAheadContext } from "@/Views/Providers/RenderAhead/render-ahead-context";

import { ExportLoopDialog } from "./ExportLoopDialog";
import { SongBoard } from "./SongBoard";
import { SongDrawer } from "./SongDrawer";
import { SongStatusBar } from "./SongStatusBar";
import { SongStatusNotes } from "./SongStatusNotes";
import { SongTransportBar } from "./SongTransportBar";

interface EngineLoop
{
  readonly start: number;
  readonly end: number;
}

function statusLine(status: EngineStatus): string
{
  return [status.state, status.detail, status.channel, status.sampleRate, status.bufferFrames, status.xruns].join("|");
}

function sameStatusLine(current: EngineStatus | null, next: EngineStatus): boolean
{
  return current !== null && statusLine(current) === statusLine(next);
}

function loopOf(status: EngineStatus): EngineLoop | null
{
  return status.loopStart !== null && status.loopEnd !== null ? { start: status.loopStart, end: status.loopEnd } : null;
}

export function SongWorkspace({
  engine,
  session,
  telemetry,
  fileDropping = false,
  projectId,
  songId,
  exportName,
  compileSong,
  score,
  revision,
  projectFiles,
  memory,
  analysis,
  soundBanks,
  pluginTracks,
  selection,
  onSelectionChange,
  onQuickAsk,
  pendingPlay,
  onPendingPlayStarted,
  renderWorkArea,
}: SongWorkspaceProps)
{
  const { t } = useTranslation("home");
  const notifications = useContext(NotificationsContext);
  const preferences = usePreferences();
  const content = useContent();
  const drawerTab = useSongDrawerTab();
  const boardView = useSongBoardCompact();
  const rootRef = useRef<HTMLDivElement>(null);
  const boardWrapperRef = useRef<HTMLDivElement>(null);
  const [availableHeight, setAvailableHeight] = useState(0);
  const [draggedHeight, setDraggedHeight] = useState<number | null>(null);
  const [windowHeight, setWindowHeight] = useState(() => (typeof window === "undefined" ? 0 : window.innerHeight));
  const [effectsFocus] = useState(() => new SongEffectsFocus());
  const [soundRequests, setSoundRequests] = useState(0);
  const [collapseOverride, setCollapseOverride] = useState<boolean | null>(null);
  const playing = usePlaybackPlaying(telemetry);
  const editLock = useEditLock();
  const [loopValue, setLoopValue] = useState("off");
  const [loopRangeLabel, setLoopRangeLabel] = useState("");
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [parts, setParts] = useState<readonly PlaybackFormPart[]>([]);
  const [clipColumn, setClipColumn] = useState<number | null>(null);
  const [performed, setPerformed] = useState<PerformedScore | null>(null);
  const [plan, setPlan] = useState<RenderPlan | null>(null);
  const [automix, setAutomix] = useState<AutoMixReport | null>(null);
  const notePreview = useMemo(() => new NotePreview(engine), [engine]);
  const [engineLoop, setEngineLoop] = useState<EngineLoop | null>(null);
  const [hasNotes, setHasNotes] = useState(false);
  const [warnings, setWarnings] = useState<readonly RenderPlanWarning[]>([]);
  const [trackOrder, setTrackOrder] = useState<readonly string[]>([]);
  const [trackMix, setTrackMix] = useState<ReadonlyMap<string, TrackMixState>>(new Map());
  const [note, setNote] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const songKey = StudioReadiness.songKey(projectId, songId);
  const lastSongKey = useRef(songKey);
  const playRequest = useRef({ pendingPlay, onPendingPlayStarted });

  playRequest.current = { pendingPlay, onPendingPlayStarted };
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const masterTarget = parsed.master["target"] ?? null;
  const manualLoudness = ExportLoudnessTarget.hasManualLoudness(parsed);
  const loudnessTargetLufs = ExportLoudnessTarget.loudnessTargetLufs(parsed, masterTarget);

  useEffect(() => {
    const root = rootRef.current;
    const board = boardWrapperRef.current;

    if (root === null || board === null || typeof ResizeObserver === "undefined") {
      return;
    }

    const measure = (): void => {
      const chrome = board.getBoundingClientRect().top - root.getBoundingClientRect().top;
      let below = 0;

      for (let row = board.nextElementSibling; row !== null; row = row.nextElementSibling) {
        if (row.getAttribute("data-testid") !== "song-drawer") {
          below += row.getBoundingClientRect().height;
        }
      }

      setAvailableHeight(Math.max(0, Math.round(root.clientHeight - chrome - below)));
    };

    const observer = new ResizeObserver(measure);

    observer.observe(root);
    measure();

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onWindowResize = (): void => setWindowHeight(window.innerHeight);

    window.addEventListener("resize", onWindowResize);

    return () => window.removeEventListener("resize", onWindowResize);
  }, []);

  const drawerCollapsed = collapseOverride ?? SongDrawerLayout.shouldAutoCollapse(windowHeight);
  const drawerHeight = draggedHeight === null ? SongDrawerLayout.autoHeight(availableHeight) : SongDrawerLayout.clampHeight(draggedHeight, availableHeight);

  useEffect(() => {
    let cancelled = false;

    void preferences.getAudio().then((stored) => {
      if (cancelled) {
        return;
      }

      if (stored.bufferFrames !== DEFAULT_AUDIO_PREFERENCE.bufferFrames) {
        void session.setBufferFrames(stored.bufferFrames);
      }

      if (stored.deviceId !== DEFAULT_AUDIO_PREFERENCE.deviceId) {
        void engine.playbackSetDevice(stored.deviceId);
      }

      if (stored.playbackQuality !== undefined && stored.playbackQuality !== "high") {
        void session.setQuality(stored.playbackQuality);
      }

      session.renderAhead.setMode(stored.renderAhead ?? "auto");
    });

    return () => {
      cancelled = true;
    };
  }, [engine, preferences, session]);

  const inventory = content.catalog;

  useEffect(() => {
    let cancelled = false;

    const run = async (): Promise<void> => {
      session.readiness.loading(songKey);

      if (lastSongKey.current !== songKey) {
        lastSongKey.current = songKey;
        setLoopValue("off");
        setEngineLoop(null);
        onSelectionChange(EMPTY_SONG_SELECTION);
        setTrackMix(new Map());
        setPlan(null);
        setAutomix(null);
        await session.stop();
        await session.clearLoop();
        await session.seek(0);
        await session.reset();
      }

      await Promise.resolve();

      if (cancelled) {
        return;
      }

      const loaded = await session.load(score, revision).catch((error: unknown) => {
        StructuredLoggerFactory.applicationLogger.error("song.load_failed", error, { songId });
        notifications?.notify(t("bootstrap.songLoadFailed", { message: error instanceof Error ? error.message : String(error) }), { tone: "error" });

        return false;
      });

      if (!cancelled) {
        session.readiness.loaded(songKey);
      }

      if (!loaded || cancelled) {
        return;
      }

      const currentPlan = session.currentPlan();
      const performedScore = session.currentPerformed();
      const ids = currentPlan?.tracks.map((track) => track.id) ?? [];
      const mix = new Map<string, TrackMixState>();

      for (const id of ids) {
        mix.set(id, session.trackMix.state(id));
      }

      setParts(performedScore === null ? [] : PlaybackFormParts.build(parsed, performedScore));
      setPerformed(performedScore);
      setPlan(currentPlan);
      setAutomix(session.automix());
      setTrackOrder(ids);
      setTrackMix(mix);
      setHasNotes((currentPlan?.events.length ?? 0) > 0);
      setWarnings(session.warnings());

      if (playRequest.current.pendingPlay === songId) {
        playRequest.current.onPendingPlayStarted();
        void session.play();
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [inventory, notifications, onSelectionChange, parsed, songId, songKey, score, session, revision, t]);

  useEffect(() => {
    onSelectionChange((current) => SongSelectionChanges.withinScore(current, parsed));
  }, [onSelectionChange, parsed]);

  useEffect(() =>
    session.subscribeRemix(() => {
      setPlan(session.currentPlan());
      setAutomix(session.automix());
      setWarnings(session.warnings());
    }), [session]);

  useEffect(() => {
    let cancelled = false;

    const poll = (): void => {
      void session.status().then((next) => {
        if (!cancelled) {
          setStatus((current) => (sameStatusLine(current, next) ? current : next));
          setEngineLoop((current) => (current?.start === next.loopStart && current?.end === next.loopEnd ? current : loopOf(next)));
        }
      }).catch(() => undefined);
    };

    poll();
    const timer = setInterval(poll, 2_000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [session]);

  useEngineLoopRestore(engineLoop, parts, setLoopValue, setLoopRangeLabel);

  const runCommands = (commands: readonly ScoreCommand[]): boolean => {
    const outcome = projectFiles.applyScoreTransaction(commands, { source: "user" });

    setNote(outcome.ok ? null : outcome.error);

    return outcome.ok;
  };

  const runBoardCommands = (commands: readonly ScoreCommand[]): boolean => {
    const ok = runCommands(commands);

    if (ok) {
      onSelectionChange((current) => ({ ...current, cell: null, previewVariant: null }));
    }

    return ok;
  };

  const clearClip = (): void => {
    onSelectionChange((current) => ({ ...current, cell: null, previewVariant: null }));
  };

  const togglePlay = (): void => {
    if (playing) {
      void session.pause();
    } else {
      void session.play();
    }
  };

  useClipTrackLive(session.renderAhead, selection.cell?.track ?? null);
  const audioTools = useSongAudioTools({ score: parsed, performed, parts, selection, column: clipColumn, telemetry, run: runCommands, onNote: setNote });
  const partSelection = useSongPartSelection({ parts, selection, onSelectionChange, session, engineLoop, loopValue, onLoopValue: setLoopValue, onLoopRangeLabel: setLoopRangeLabel });

  const selectCell = (cell: ClipSelection, column?: SongBoardColumn): void => {
    setClipColumn(column?.index ?? null);
    onSelectionChange((current) => SongSelectionChanges.toggleCell(current, cell));
  };

  const showSound = (track: string): void => {
    onSelectionChange((current) => ({ ...current, cell: null, track }));
    setSoundRequests((count) => count + 1);
  };

  const selectTrack = (track: string): void => {
    onSelectionChange((current) => SongSelectionChanges.toggleTrack(current, track));
  };

  const keepVariant = (columnIndex: number, variant: string | null): void => {
    const entry = parsed.form[columnIndex];

    if (entry === undefined || (entry.variant ?? null) === variant) {
      onSelectionChange((current) => ({ ...current, previewVariant: null }));

      return;
    }

    playbackLock.variantKept();
    runBoardCommands(SongBoardCommands.setFormEntryVariant(columnIndex, variant));
  };

  const auditionVariant = (columnIndex: number, variant: string | null): void => {
    const part = parts[columnIndex];

    if (part === undefined) {
      return;
    }

    onSelectionChange((current) => ({ ...current, previewVariant: { columnIndex, variant } }));
    setLoopValue(SongLoopValue.of({ section: part.section, occurrence: part.occurrence, variant }));

    void session.loopSection(part.section, part.occurrence, variant).then((applied) => {
      if (applied) {
        playbackLock.variantAuditioned();
        void session.play();

        return;
      }

      keepVariant(columnIndex, variant);
    });
  };

  const toggleMute = (track: string, muted: boolean): void => {
    setTrackMix((current) => new Map(current).set(track, { mute: muted, solo: current.get(track)?.solo ?? false }));
    void session.trackMix.set(track, { mute: muted });
  };

  const toggleSolo = (track: string, solo: boolean): Promise<void> => {
    setTrackMix((current) => new Map(current).set(track, { mute: current.get(track)?.mute ?? false, solo }));

    return session.trackMix.set(track, { solo });
  };

  const toggleSelectedMute = (): void => {
    const track = selection.track;

    if (track === null) {
      return;
    }

    toggleMute(track, !(trackMix.get(track)?.mute ?? false));
  };

  const toggleSelectedSolo = (): void => {
    const track = selection.track;

    if (track === null) {
      return;
    }

    void toggleSolo(track, !(trackMix.get(track)?.solo ?? false));
  };

  const audition = useSoundAudition({
    session,
    score,
    parsed,
    performed,
    parts,
    selectedPart: selection.part,
    playing,
    engineLoop,
    soloOf: (track) => trackMix.get(track)?.solo ?? false,
    onSolo: toggleSolo,
    onLoopValue: setLoopValue,
    onCommit: runCommands,
  });

  const playbackLock = useSongPlaybackLock({ lock: projectFiles.editLock, playing, listening: audition.listening, previewVariant: selection.previewVariant });

  const removeTrack = (track: string): void => {
    if (runBoardCommands(SongBoardCommands.removeTrack(track))) {
      onSelectionChange(EMPTY_SONG_SELECTION);
    }
  };

  const removeSelectedClip = (): void => {
    const commands = selection.cell === null || editLock.locked ? [] : SongBoardCommands.removeClip(parsed, selection.cell);

    if (commands.length > 0) {
      runBoardCommands(commands);
    }
  };

  useSongShortcuts({
    onTogglePlay: () => {
      if (hasNotes) {
        togglePlay();
      }
    },
    onToggleLoop: partSelection.toggleLoop,
    onJump: partSelection.jumpPart,
    onToggleMute: toggleSelectedMute,
    onToggleSolo: toggleSelectedSolo,
    onClearSelection: partSelection.clearSelection,
    onDeleteClip: removeSelectedClip,
    onAudio: audioTools.shortcut,
  });

  const trackMixOf = useCallback((track: string) => trackMix.get(track) ?? SONG_TRACK_MIX_DEFAULT, [trackMix]);

  const boardHandlers = useStableHandlers({
    onAddLayer: (track: string) => runBoardCommands(SongBoardCommands.addLayer(track, parsed.layers)),
    onClearClips: (track: string) => runBoardCommands(SongBoardCommands.clearClips(track)),
    onClearSelection: partSelection.clearSelection,
    onAuditionVariant: auditionVariant,
    onDuplicateFormEntry: (column: SongBoardColumn) => runBoardCommands(SongBoardCommands.duplicateFormEntry(column)),
    onKeepVariant: keepVariant,
    onMoveFormEntry: (from: number, to: number) => runBoardCommands(SongBoardCommands.moveFormEntry(from, to)),
    onMoveLayer: (from: number, to: number) => runBoardCommands(SongBoardCommands.moveLayer(from, to)),
    onMoveTrack: (from: number, to: number) => runBoardCommands(SongBoardCommands.moveTrack(from, to)),
    onReorderTracks: (order: readonly string[]) => runBoardCommands(SongBoardCommands.reorderTracks(parsed.tracks.map((track) => track.name), order)),
    onRemoveFormEntry: (index: number) => runBoardCommands(SongBoardCommands.removeFormEntry(index)),
    onRemoveClip: (clip: ClipSelection) => runBoardCommands(SongBoardCommands.removeClip(parsed, clip)),
    onRemoveLayer: (name: string) => runBoardCommands(SongBoardCommands.removeLayer(name)),
    onRemoveTrack: removeTrack,
    onDuplicateTrack: (track: string) => runBoardCommands(SongBoardCommands.duplicateTrack(parsed, track)),
    onAddTrack: (role: string) => {
      const added = SongBoardCommands.addTrack(parsed, role, inventory);

      if (runBoardCommands(added.commands)) {
        showSound(added.track);
      }
    },
    onSelectCell: selectCell,
    onSeek: (frame: number) => void session.seek(frame),
    onSelectPart: partSelection.selectPart,
    onSelectTrack: selectTrack,
    onSetLevel: (track: string, level: number) => runCommands(SongBoardCommands.setTrackLevel(track, level)),
    onPreviewLevel: (track: string, deltaDb: number | null) => void session.trackMix.preview(track, deltaDb === null ? null : { levelDeltaDb: deltaDb }),
    onToggleMute: toggleMute,
    onToggleSolo: toggleSolo,
    onAutomation: (commands: readonly ScoreCommand[]) => runCommands(commands),
    onEffects: (commands: readonly ScoreCommand[]) => runCommands(commands),
  });

  const songExport = useSongExport({
    sounds: () => projectFiles.assets.soundTexts(),
    analysis,
    session,
    content,
    exportName,
    project: () => projectFiles.get(),
    songId,
    otherSongPlans: () =>
      projectFiles.get().songs.flatMap((entry) => {
        const plan = entry.id === songId ? null : compileSong(entry);

        return plan === null ? [] : [{ id: entry.id, plan }];
      }),
    projectPath: projectFiles.canonicalPath(),
    projectStatus: projectFiles.status(),
    engineLoop,
    loudnessTargetLufs,
    manualLoudness,
    parts,
    timeSignature: { numerator: parsed.header.meterNum, denominator: parsed.header.meterDen },
  });

  const comparison = useTransportAudition(session, () => songExport.setNote(t("bootstrap.audition.pinned")));

  const exportTrack = (track: string): void => {
    const layers = parsed.layers.filter((layer) => layer.parent === track).map((layer) => layer.name);

    songExport.exportTrackMp3([track, ...layers], track);
  };

  const header = parsed.header;

  return (
    <RenderAheadContext.Provider value={session.renderAhead}>
      <div ref={rootRef} className="flex h-full flex-col bg-background" data-testid="project-studio">
        <div ref={boardWrapperRef} className="flex min-h-0 flex-1" style={{ minHeight: SONG_BOARD_MIN_HEIGHT }}>
          {renderWorkArea(
            <div className="flex h-full min-h-0 flex-col" data-testid="song-workspace">
              <SongTransportBar
                loopExportBlock={SongExportBlocks.loop(analysis !== undefined, engineLoop !== null)}
                songExportBlock={SongExportBlocks.song(analysis !== undefined, hasNotes)}
                canPin={hasNotes}
                canPlay={hasNotes}
                canLoop={parts.length > 0}
                loopRangeLabel={loopRangeLabel}
                looping={loopValue !== "off" || engineLoop !== null}
                loudness={null}
                playing={playing}
                telemetry={telemetry}
                header={header}
                onHeaderChange={(patch) => {
                  const outcome = projectFiles.applyScoreTransaction([{ kind: "setHeader", ...patch }], { source: "user" });

                  if (!outcome.ok) {
                    songExport.setNote(outcome.error);
                  }
                }}
                exportingSong={songExport.exportingSong}
                onExportSongMp3={songExport.exportSongMp3}
                onExportLoop={() => setExportOpen(true)}
                onExportMidi={songExport.exportMidi}
                onExportGame={songExport.exportGame}
                onExportDawproject={songExport.exportDawproject}
                onExportReaper={songExport.exportReaper}
                onCollectProject={songExport.collectProject}
                onExportStems={() => songExport.exportStems("premaster")}
                onExportMasteredStems={() => songExport.exportStems("mastered")}
                onStopLoop={partSelection.stopLoop}
                onToggleLoop={partSelection.toggleLoop}
                audition={comparison.state}
                onAudition={comparison.playSide}
                onPinRender={comparison.togglePin}
                onStop={() => void session.stop()}
                onTogglePlay={togglePlay}
                compact={boardView.compact}
                onToggleCompact={boardView.toggle}
                audioTools={audioTools.view}
              />
              <SongStatusNotes activity={songExport.activity} info={songExport.note} warning={note} onDismissActivity={songExport.dismissActivity} />
              <div className="flex min-h-0 flex-1 flex-col">
                <AudioToolContext.Provider value={audioTools.board}>
                  <SongBoard
                    loop={engineLoop}
                    parts={parts}
                    performed={performed}
                    songKey={songKey}
                    score={score}
                    selection={selection}
                    telemetry={telemetry}
                    trackMix={trackMixOf}
                    trackOrder={trackOrder}
                    warnings={warnings}
                    effectsFocus={effectsFocus}
                    onShowSound={showSound}
                    {...boardHandlers}
                    {...(analysis === undefined ? {} : { onExportTrack: exportTrack })}
                    dropping={fileDropping}
                    compact={boardView.compact}
                  />
                </AudioToolContext.Provider>
              </div>
            </div>,
          )}
        </div>
        <SongDrawer
          audition={audition}
          collapsed={drawerCollapsed}
          height={drawerHeight}
          initialTab={drawerTab.tab}
          automix={automix}
          {...(analysis === undefined ? {} : { analysis })}
          {...(soundBanks === undefined ? {} : { soundBanks })}
          {...(pluginTracks === undefined ? {} : { pluginTracks })}
          plan={plan}
          projectFiles={projectFiles}
          score={score}
          selection={selection}
          telemetry={telemetry}
          trackOrder={trackOrder}
          effectsFocus={effectsFocus}
          soundRequests={soundRequests}
          onClose={clearClip}
          onResize={(next) => setDraggedHeight(SongDrawerLayout.clampHeight(next, availableHeight))}
          onSelectTrack={(track) => onSelectionChange((current) => ({ ...current, track }))}
          onPreviewMix={(track, change) => void session.trackMix.preview(track, change)}
          onTabChange={drawerTab.remember}
          onPreviewNote={(track, pitch, velocity) => notePreview.play(track, pitch, velocity)}
          onToggleCollapsed={() => setCollapseOverride(!drawerCollapsed)}
          {...(onQuickAsk === undefined ? {} : { onQuickAsk })}
        />
        <SongStatusBar
          status={status}
          telemetry={telemetry}
          trackIds={() => session.currentPlan()?.tracks.map((track) => track.id) ?? []}
          warnings={warnings}
          {...(memory === undefined ? {} : { memory })}
          onSelectTrack={(track) => onSelectionChange((current) => ({ ...current, cell: null, track }))}
        />
        <ExportLoopDialog open={exportOpen} onOpenChange={setExportOpen} onExport={songExport.exportLoop} />
      </div>
    </RenderAheadContext.Provider>
  );
}
