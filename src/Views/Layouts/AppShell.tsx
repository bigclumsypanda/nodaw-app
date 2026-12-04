import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { STYLE_CARDS } from "@/Application/Agents/Config/StyleCardsData";
import { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { ChatFocusChip } from "@/Application/Chat/Interfaces/ChatFocusChip";
import { SOUND_MENTION_TYPE } from "@/Application/Chat/Mentions/Config/AttachmentMentionConfig";
import type { MentionItem } from "@/Application/Chat/Mentions/Interfaces/MentionItem";
import { ContentOfferChannel } from "@/Application/Content/Models/ContentOfferChannel";
import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import type { HomeService } from "@/Application/Home/Interfaces/HomeService";
import type { McpServices } from "@/Application/Mcp/Interfaces/McpServices";
import type { RecentDocumentRecord } from "@/Application/Persistence/Interfaces/RecentDocumentRecord";
import { PluginSourcesBuilder } from "@/Application/Plugins/Models/PluginSourcesBuilder";
import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { ProjectRecoveryOffer } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoveryOffer";
import { AudioTrackPlacer } from "@/Application/Projects/Takes/Models/AudioTrackPlacer";
import type { PiAppRuntime } from "@/Application/Providers/Pi/Interfaces/PiAppRuntime";
import { SongSummarizer } from "@/Application/Songs/Models/SongSummarizer";
import { ProjectOpeningOverlay } from "@/Views/Components/App/ProjectOpeningOverlay";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/Views/Components/Ui/resizable";
import { AboutDialog } from "@/Views/Containers/App/AboutDialog";
import { LogViewerDialog } from "@/Views/Containers/App/LogViewerDialog";
import { RecommendedPacksDialog } from "@/Views/Containers/App/RecommendedPacksDialog";
import { ArchivedChatsPanel } from "@/Views/Containers/Chat/ArchivedChatsPanel";
import { WorkspaceFilesPanel } from "@/Views/Containers/Files/WorkspaceFilesPanel";
import { ProjectAgentPage } from "@/Views/Containers/Projects/ProjectAgentPage";
import { SongNameDialog } from "@/Views/Containers/Song/SongNameDialog";
import { SongWorkspace } from "@/Views/Containers/Song/SongWorkspace";
import { useAgentLibrary } from "@/Views/Hooks/App/useAgentLibrary";
import { useAgentRuntimes } from "@/Views/Hooks/App/useAgentRuntimes";
import { useAssistantFileServices } from "@/Views/Hooks/App/useAssistantFileServices";
import { useAssistantPanel } from "@/Views/Hooks/App/useAssistantPanel";
import { useAssistantRevealOnInquiry } from "@/Views/Hooks/App/useAssistantRevealOnInquiry";
import { useFileDropGuard } from "@/Views/Hooks/App/useFileDropGuard";
import { useGearServices } from "@/Views/Hooks/App/useGearServices";
import { usePluginServices } from "@/Views/Hooks/App/usePluginServices";
import { useProjectOpening } from "@/Views/Hooks/App/useProjectOpening";
import { useScopedChatSessions } from "@/Views/Hooks/App/useScopedChatSessions";
import { useShellShortcuts } from "@/Views/Hooks/App/useShellShortcuts";
import { useChatAttachmentFiles } from "@/Views/Hooks/Chat/useChatAttachmentFiles";
import { useFileDrops } from "@/Views/Hooks/Files/useFileDrops";
import { useTakeClipsContext } from "@/Views/Hooks/Files/useTakeClipsContext";
import { useWorkspaceFiles } from "@/Views/Hooks/Files/useWorkspaceFiles";
import { useWorkspaceTakeServices } from "@/Views/Hooks/Files/useWorkspaceTakeServices";
import { useRecentProjectSummaries } from "@/Views/Hooks/Projects/useRecentProjectSummaries";
import { usePiModelListFreshness } from "@/Views/Hooks/Providers/usePiModelListFreshness";
import { usePlaybackTelemetry } from "@/Views/Hooks/Song/usePlaybackTelemetry";
import { usePluginTracks } from "@/Views/Hooks/Song/usePluginTracks";
import { useSongCommands } from "@/Views/Hooks/Song/useSongCommands";
import { useSongPlanCompiler } from "@/Views/Hooks/Song/useSongPlanCompiler";
import { useSoundEffectLibrary } from "@/Views/Hooks/SoundEffects/useSoundEffectLibrary";
import { AppGlobalPage } from "@/Views/Layouts/AppGlobalPage";
import { AppNavigationRail } from "@/Views/Layouts/AppNavigationRail";
import { AppTitleBar } from "@/Views/Layouts/AppTitleBar";
import { HomeWorkspace } from "@/Views/Layouts/HomeWorkspace";
import { AppShellViews } from "@/Views/Layouts/Shell/Models/AppShellViews";
import { WindowResizeGrips } from "@/Views/Layouts/WindowResizeGrips";
import { cn } from "@/Views/Lib/Cn/cn";
import { APP_NAVIGATION_PRIMARY } from "@/Views/Models/App/Config/AppNavigationItems";
import type { AppView } from "@/Views/Models/App/Types/AppView";
import { WorkspaceFileMentions } from "@/Views/Models/Files/Models/WorkspaceFileMentions";
import { EMPTY_SONG_SELECTION } from "@/Views/Models/Song/Config/SongSelectionDefaults";
import type { SongListActions } from "@/Views/Models/Song/Interfaces/SongListActions";
import { AudioTrackPlacementNote } from "@/Views/Models/Song/Models/AudioTrackPlacementNote";
import { SongChatContext } from "@/Views/Models/Song/Models/SongChatContext";
import { SongSelectionChanges } from "@/Views/Models/Song/Models/SongSelectionChanges";
import { TrackLoadReader } from "@/Views/Models/Song/Models/TrackLoadReader";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import { ProjectChatPanel } from "@/Views/Pages/Chat/ProjectChatPanel";
import { SongsPage } from "@/Views/Pages/Songs/SongsPage";
import { SoundEffectsPage } from "@/Views/Pages/SoundEffects/SoundEffectsPage";
import { useAppInfo } from "@/Views/Providers/AppInfo/app-info-context";
import { AssistantFilesContext } from "@/Views/Providers/AssistantFiles/assistant-files-context";
import { useContent } from "@/Views/Providers/Content/content-context";
import { EditLockProvider } from "@/Views/Providers/EditLock/EditLockProvider";
import { GearContext } from "@/Views/Providers/Gear/gear-context";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";
import { usePersistence } from "@/Views/Providers/Persistence/persistence-context";
import { PluginsContext } from "@/Views/Providers/Plugins/plugins-context";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";
import { SongMetadataProvider } from "@/Views/Providers/SongMetadata/SongMetadataProvider";
import { SongsExportProvider } from "@/Views/Providers/SongsExport/SongsExportProvider";
import { StudioSetupProvider } from "@/Views/Providers/StudioSetup/StudioSetupProvider";
import { TakeClipsContext } from "@/Views/Providers/TakeClips/take-clips-context";
import { TipsProvider } from "@/Views/Providers/Tips/TipsProvider";

export function AppShell({ homeService, bridge, piRuntime, mcpServices }: {
  readonly homeService: HomeService;
  readonly bridge: NativeBridge;
  readonly piRuntime: PiAppRuntime;
  readonly mcpServices: McpServices;
})
{
  const { t } = useTranslation();
  const appInfo = useAppInfo();
  const { persistence } = usePersistence();
  const { notify } = useNotifications();
  const files = homeService.projectFiles;
  const project = useSyncExternalStore(useCallback((listener) => files.subscribe(listener), [files]), () => files.current());
  const status = useSyncExternalStore(useCallback((listener) => files.subscribe(listener), [files]), () => files.status());
  const song = useSyncExternalStore(useCallback((listener) => files.subscribe(listener), [files]), () => files.currentSong());
  const songCommands = useSongCommands(files);
  const [pendingPlay, setPendingPlay] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [view, setView] = useState<AppView>("home");
  const assistant = useAssistantPanel();
  const home = project === null;
  const [recents, setRecents] = useState<readonly RecentDocumentRecord[]>([]);
  const [recovery, setRecovery] = useState<readonly ProjectRecoveryOffer[]>([]);
  const [about, setAbout] = useState(false);
  const [logs, setLogs] = useState(false);
  const [archived, setArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [songSelection, setSongSelection] = useState<SongSelection>(EMPTY_SONG_SELECTION);
  const quickAsk = useRef<((message: string) => void) | null>(null);
  const chats = useScopedChatSessions(persistence.chat);
  const agentLibrary = useAgentLibrary({ persistence, files, project, mcpServices });
  const resources = agentLibrary.project.resources;
  const content = useContent();
  const [offeredPacks, setOfferedPacks] = useState<{ readonly title: string; readonly packs: readonly ContentIndexPack[] }>({ title: "", packs: [] });
  const contentOffers = useMemo(() => new ContentOfferChannel(), []);

  const songMentions = useMemo(() => [...SongChatContext.mentions(song?.score ?? "", project?.songs ?? []), ...WorkspaceFileMentions.of(project?.files ?? [])], [
    project?.files,
    project?.songs,
    song?.score,
  ]);

  const workspace = useWorkspaceFiles(files, bridge);

  useEffect(() => {
    workspace.takes.retryUnavailable();
    workspace.clips.retryUnavailable();
  }, [content.packs, workspace.clips, workspace.takes]);

  const [filesShown, setFilesShown] = useState(false);
  const songItems = useMemo(() => (project?.songs ?? []).map((entry) => ({ id: entry.id, name: entry.name, durationSeconds: SongSummarizer.summarize(entry).durationSeconds })), [project?.songs]);
  const songChips = useMemo(() => SongChatContext.chips(songSelection), [songSelection]);
  const songFocus = useMemo(() => SongChatContext.focus(songSelection), [songSelection]);

  const removeFocusChip = useCallback((chip: ChatFocusChip): void => {
    setSongSelection((current) => SongSelectionChanges.withoutChip(current, chip));
  }, []);

  const sendQuickAsk = useCallback((message: string): void => {
    quickAsk.current?.(message);
  }, []);

  const registerQuickAsk = useCallback((send: ((message: string) => void) | null): void => {
    quickAsk.current = send;
  }, []);

  const stems = useMemo(() => new StemMeasurementStore(bridge), [bridge]);
  const preferences = usePreferences();
  const pluginStorage = useMemo(() => ({ repository: persistence.pluginIndex, library: persistence.pluginLibrary, preferences }), [persistence, preferences]);
  const plugins = usePluginServices(bridge, pluginStorage, files);
  const gear = useGearServices(bridge, preferences, files, content.packs);
  const soundEffects = useSoundEffectLibrary(persistence.soundEffects, bridge);
  const pluginsContext = useMemo(() => ({ services: plugins, openPage: () => setView("plugins"), browser: bridge }), [plugins, bridge]);
  const showStudioSetup = useCallback(() => setView("studio"), []);
  const leaveStudioSetup = useCallback(() => setView("home"), []);
  const finishStudioSetup = useCallback(() => setView(home ? "home" : "songs"), [home]);
  const openSettings = useCallback(() => setView("settings"), []);

  const playbackSession = useMemo(() =>
    new PlaybackSession(bridge, {
      dependencies: () => files.current()?.dependencies ?? [],
      content: content.getCatalog,
      sounds: () => files.assets.soundTexts(),
      samples: () => files.assets.registeredSamples(),
      stems,
      plugins: () => PluginSourcesBuilder.of(files.current(), files.currentSong(), plugins.catalog),
      takes: workspace.clips,
      renderAhead: bridge,
      project: () => files.current()?.id ?? null,
    }), [
    bridge,
    content.getCatalog,
    files,
    plugins,
    stems,
    workspace.clips,
  ]);

  useEffect(() => plugins.editors.setLiveTracks(playbackSession.renderAhead), [plugins, playbackSession]);

  const opening = useProjectOpening(project, song?.name ?? null, playbackSession.preparation, {
    listen: (listener) => bridge.listenForPluginEvents(listener),
    nameOf: (id) => plugins.catalog.installed().get(id)?.name ?? id,
  }, playbackSession.renderAhead.store);

  const openNamed = opening.named;

  const takeClipsContext = useTakeClipsContext({ workspace, files, session: playbackSession, show: setView });

  const telemetry = usePlaybackTelemetry(playbackSession);
  const trackLoad = useCallback(() => TrackLoadReader.read(telemetry, playbackSession), [telemetry, playbackSession]);

  const songActions: SongListActions = {
    play: (id) => {
      if (id !== song?.id) {
        songCommands.activate(id);
        setPendingPlay(id);

        return;
      }

      void (telemetry.playing() ? playbackSession.pause() : playbackSession.play());
    },
    open: (id) => {
      songCommands.activate(id);
      setView("song");
    },
    rename: setRenaming,
    duplicate: songCommands.duplicate,
    remove: songCommands.remove,
    move: songCommands.move,
  };

  useEffect(() => {
    files.setContentProvider(content.getCatalog);
  }, [files, content.getCatalog]);

  useEffect(() => {
    files.assets.setSampleRegistrar({ register: (samples) => bridge.registerProjectSamples(samples), release: (names) => bridge.releaseProjectSamples(names) });

    return () => files.assets.setSampleRegistrar(null);
  }, [bridge, files]);

  const pluginTracks = usePluginTracks(bridge, files, content.getCatalog, plugins.catalog, playbackSession.renderAhead.store);
  const { compileSong, songsExporter } = useSongPlanCompiler(files, content.getCatalog, plugins.catalog, stems, workspace.clips, bridge, playbackSession.renderAhead.store);
  const assistantFilesContext = useAssistantFileServices({ bridge, persistence, preferences, content, songsExporter, projectId: project?.id ?? null, notify });
  const assistantFiles = assistantFilesContext.services;

  useFileDropGuard();
  usePiModelListFreshness(piRuntime.providerRegistry);

  const { chatRunner, mcpServer, inquiries } = useAgentRuntimes({
    bridge,
    piRuntime,
    homeService,
    mcpServices,
    agentResources: resources,
    content: content.getCatalog,
    contentOffers,
    stems,
    playback: playbackSession,
    plugins,
    gear,
    soundEffects,
    assistantFiles,
    workspaceFiles: workspace.reader,
    fileStore: workspace.service,
    takeClips: workspace.clips,
    trackLoad,
  });

  useAssistantRevealOnInquiry(inquiries, assistant.reveal);

  const getCatalog = content.getCatalog;

  useEffect(() =>
    contentOffers.subscribe((styleCardId) => {
      const card = STYLE_CARDS.find((entry) => entry.id === styleCardId);
      const packs = card === undefined ? [] : ContentRecommendations.forStyle(card, getCatalog());

      if (card !== undefined && packs.length > 0) {
        setOfferedPacks({ title: t("content:recommended.styleTitle", { name: card.name }), packs });
      }
    }), [contentOffers, getCatalog, t]);

  const attachments = useChatAttachmentFiles(bridge);

  const takeServices = useWorkspaceTakeServices({ workspace, audio: bridge, songCommands, show: setView, files });

  const fileDrop = useFileDrops({
    bridge,
    service: workspace.service,
    cover: (paths) => workspace.coverDrops.deliver(paths),
    attach: attachments.addFiles,
    library: (path) => content.libraries.add(path),
    board: (added, section) => {
      const { error } = AudioTrackPlacer.place(files, added, section ?? songSelection.part?.section ?? null);

      if (error !== null) {
        notify(AudioTrackPlacementNote.of(error, files.editLock.state().agent, (key) => t(key)), { tone: "error" });
      }
    },
  });

  const recentSummaries = useRecentProjectSummaries(homeService, recents);

  const execute = useCallback(async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);

    try {
      await action();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }, [notify]);

  const lockedOut = useCallback((reason: "edit" | "song"): boolean => {
    const lock = files.editLock.state();
    const blocked = reason === "edit" ? lock.locked : lock.agent;

    if (blocked) {
      notify(t(lock.agent ? "home:editLock.agentHint" : "home:editLock.playbackHint"), { tone: "info" });
    }

    return blocked;
  }, [files, notify, t]);

  const undo = useCallback((): void => {
    if (!lockedOut("edit")) {
      files.undo();
    }
  }, [files, lockedOut]);

  const redo = useCallback((): void => {
    if (!lockedOut("edit")) {
      files.redo();
    }
  }, [files, lockedOut]);

  const open = useCallback(async (action: () => Promise<void>): Promise<void> => {
    chatRunner.abort();
    await action();

    if (files.current() !== null) {
      setView("song");
    }
  }, [chatRunner, files]);

  const save = useCallback(async (saveAs = false): Promise<void> => {
    if (saveAs || files.canonicalPath() === null) {
      await files.saveProjectAs();
    } else {
      await files.saveProject();
    }

    const path = files.canonicalPath();
    const current = files.current();

    if (path !== null && current !== null) {
      const now = new Date().toISOString();
      await persistence.documents.upsert({ id: current.id, filePath: path, fileName: path.split(/[\\/]/u).at(-1) ?? current.name, title: current.name, updatedAt: now }).catch(() => undefined);
      await persistence.recents.recordEdit(current.id, now).catch(() => undefined);
    }
  }, [files, persistence]);

  const scanRecovery = useCallback((): void => {
    void files.projectRecovery().scan().then((scan) => setRecovery(scan.offers)).catch(() => undefined);
  }, [files]);

  useEffect(() => {
    let live = true;

    const load = (): void => {
      void persistence.recents.list(30).then((rows) => {
        if (live) {
          setRecents(rows);
        }
      }).catch(() => undefined);
    };

    load();
    const unsubscribe = persistence.subscribe(load);

    if (home) {
      scanRecovery();
    }

    return () => {
      live = false;
      unsubscribe();
    };
  }, [files, persistence, home, scanRecovery]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void bridge.listenForCloseRequested?.(async () => {
      chatRunner.abort();
      await files.flush();
    }).then((stop) => {
      if (disposed) {
        stop();
      } else {
        unlisten = stop;
      }
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [bridge, chatRunner, files]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void bridge.listenForExternalOpens?.((event) => {
      const argument = event.args.find((value) => /\.nodaw$/iu.test(value));

      if (argument !== undefined) {
        const absolute = /^(?:[\\/]|[A-Za-z]:[\\/])/u.test(argument);
        const path = absolute ? argument : `${event.cwd}/${argument}`;
        void execute(() => openNamed(path.split(/[\\/]/u).at(-1) ?? path, () => open(() => homeService.openProjectFile(path))));
      }
    }).then((stop) => {
      if (disposed) {
        stop();
      } else {
        unlisten = stop;
      }
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [bridge, execute, homeService, open, openNamed]);

  useShellShortcuts({
    projectOpen: project !== null,
    onOpen: () => void execute(() => open(() => homeService.pickAndOpenProjectFile())),
    onSave: (saveAs) => void execute(() => save(saveAs)),
    onStepSong: (direction) => {
      if (!lockedOut("song")) {
        songCommands.step(direction);
      }
    },
    onUndo: undo,
    onRedo: redo,
  });

  let activeView = view;

  if (project === null) {
    activeView = AppShellViews.onHome(view) ? view : "home";
  } else if (view === "home" || view === "library") {
    activeView = "song";
  }

  if (activeView === "files" && !filesShown) {
    setFilesShown(true);
  }

  const closeProject = (): void => {
    void execute(async () => {
      chatRunner.abort();
      await playbackSession.stop();
      await files.closeProject();
      setArchived(false);
      setView("home");
    });
  };

  const mention = (item: MentionItem): void => {
    assistant.reveal();
    setArchived(false);
    workspace.mentionItem(item);
  };

  const switchProject = (action: () => Promise<void>, name?: string): void => {
    const run = (): Promise<void> =>
      open(async () => {
        await playbackSession.stop();
        await files.flush();
        await action();
      });

    void execute(() => name === undefined ? run() : opening.named(name, run));
  };

  const titleProject = project === null ? null : {
    name: project.name,
    status,
    busy,
    onUndo: undo,
    onRedo: redo,
    onSave: () => void execute(save),
    onSaveAs: () =>
      void execute(async () => {
        await save(true);
      }),
    onClose: closeProject,
    recents: recents.filter((recent) => recent.projectId !== project.id),
    unsaved: recovery.filter((offer) => offer.meta.projectId !== project.id),
    onOpenRecent: (recent: RecentDocumentRecord) => switchProject(() => homeService.openProjectFile(recent.filePath), recent.title ?? recent.fileName),
    onRestore: (projectId: ProjectRecoveryOffer["meta"]["projectId"]) =>
      switchProject(async () => {
        await files.restoreRecovery(projectId);
        setRecovery((rows) => rows.filter((row) => row.meta.projectId !== projectId));
      }),
    onMenuOpen: scanRecovery,
    songs: {
      items: songItems,
      activeId: song?.id ?? "",
      onActivate: songCommands.activate,
      onCreate: songCommands.create,
      onDuplicate: () => songActions.duplicate(song?.id ?? ""),
      onRename: () => setRenaming(song?.id ?? null),
      onRemove: () => songActions.remove(song?.id ?? ""),
      onShowAll: () => setView("songs"),
    },
  };

  return (
    <PluginsContext.Provider value={pluginsContext}>
      <StudioSetupProvider bridge={bridge} installer={plugins.installer} onDone={finishStudioSetup} onLeave={leaveStudioSetup} onShow={showStudioSetup} projectOpen={!home}>
        <GearContext.Provider value={gear}>
          <AssistantFilesContext.Provider value={assistantFilesContext}>
            <TakeClipsContext.Provider value={takeClipsContext}>
              <EditLockProvider lock={files.editLock}>
                <SongMetadataProvider coverDrops={workspace.coverDrops} dropping={fileDrop === "cover"} port={bridge} projectId={project?.id ?? null} service={workspace.metadata} onShow={setView}>
                  <SongsExportProvider exporter={songsExporter} projectId={project?.id ?? null} onShow={setView}>
                    <TipsProvider active={project !== null} files={files} focused={songFocus !== null} soundEffects={soundEffects} onOpenSettings={openSettings}>
                      <div className="flex h-screen select-none flex-col overflow-hidden bg-background text-foreground">
                        <AppTitleBar
                          bridge={bridge}
                          platform={appInfo.platform}
                          project={titleProject}
                          onOpenProject={() => void execute(() => open(() => homeService.pickAndOpenProjectFile()))}
                          onOpenAbout={() => setAbout(true)}
                          onOpenErrorLog={() => setLogs(true)}
                          {...(project === null ? {} : { assistantOpen: assistant.open, onToggleAssistant: assistant.toggle })}
                        />
                        {project === null && (
                          <HomeWorkspace
                            view={activeView}
                            onNavigate={setView}
                            agentLibrary={agentLibrary}
                            bridge={bridge}
                            mcpServer={mcpServer}
                            piRuntime={piRuntime}
                            playback={playbackSession}
                            plugins={plugins}
                            busy={busy}
                            recents={recents}
                            summaries={recentSummaries}
                            recovery={recovery}
                            onCreate={(name) =>
                              void execute(async () => {
                                await open(() => homeService.createProjectFile(name === "" ? undefined : name));
                                setOfferedPacks({ title: t("content:recommended.projectTitle"), packs: ContentRecommendations.forNewProject(content.getCatalog()) });
                              })}
                            onDiscardRecovery={(projectId) =>
                              void execute(async () => {
                                await files.projectRecovery().discard(projectId);
                                setRecovery((rows) => rows.filter((row) => row.meta.projectId !== projectId));
                              })}
                            onOpenPicker={() => void execute(() => open(() => homeService.pickAndOpenProjectFile()))}
                            onOpenRecent={(recent) => void execute(() => opening.named(recent.title ?? recent.fileName, () => open(() => homeService.openProjectFile(recent.filePath))))}
                            onRemoveRecent={(recent) =>
                              void execute(async () => {
                                await persistence.recents.remove(recent.documentId);
                              })}
                            onRestoreRecovery={(projectId) =>
                              void execute(() =>
                                open(async () => {
                                  await files.flush();
                                  await files.restoreRecovery(projectId);
                                  setRecovery((rows) => rows.filter((row) => row.meta.projectId !== projectId));
                                })
                              )}
                          />
                        )}
                        {project !== null && song !== null && (
                          <div className="flex min-h-0 flex-1">
                            <AppNavigationRail primary={APP_NAVIGATION_PRIMARY} view={activeView} onNavigate={setView} />
                            <div className="relative min-w-0 flex-1">
                              {opening.phase === "switch" && opening.name !== null && (
                                <ProjectOpeningOverlay name={opening.name} phase="switch" progress={opening.progress} tracks={opening.tracks} onSkip={opening.skip} />
                              )}
                              <SongWorkspace
                                analysis={bridge}
                                engine={bridge}
                                memory={bridge}
                                soundBanks={bridge}
                                pluginTracks={pluginTracks}
                                projectFiles={files}
                                projectId={project.id}
                                songId={song.id}
                                exportName={project.songs.length > 1 ? `${project.name} - ${song.name}` : project.name}
                                compileSong={compileSong}
                                pendingPlay={pendingPlay}
                                revision={files.revision}
                                score={song.score}
                                selection={songSelection}
                                session={playbackSession}
                                fileDropping={fileDrop === "board"}
                                telemetry={telemetry}
                                onPendingPlayStarted={() => setPendingPlay(null)}
                                onQuickAsk={sendQuickAsk}
                                onSelectionChange={setSongSelection}
                                renderWorkArea={(songView) => (
                                  <ResizablePanelGroup className="min-w-0 flex-1" orientation="horizontal">
                                    <ResizablePanel defaultSize="68%" minSize="40%">
                                      <div className="h-full min-w-0 animate-in fade-in duration-150" data-testid="workspace-song" hidden={activeView !== "song"}>
                                        {songView}
                                      </div>
                                      {filesShown && (
                                        <div className="h-full min-w-0 animate-in fade-in duration-150" data-testid="workspace-files" hidden={activeView !== "files"}>
                                          <WorkspaceFilesPanel
                                            key={project.id}
                                            files={project.files}
                                            read={workspace.read}
                                            service={workspace.service}
                                            takes={takeServices}
                                            dropping={fileDrop === "files"}
                                            onUndo={undo}
                                            onMention={(file) => mention(WorkspaceFileMentions.item(file))}
                                          />
                                        </div>
                                      )}
                                      {activeView !== "song" && activeView !== "files" && (
                                        <div key={activeView} className="h-full min-w-0 animate-in fade-in duration-150" data-testid={`workspace-${activeView}`}>
                                          {activeView === "songs" && (
                                            <SongsPage
                                              actions={songActions}
                                              activeSongId={song.id}
                                              project={project}
                                              soundCount={files.assets.soundTexts().size}
                                              telemetry={telemetry}
                                              onCreate={songCommands.create}
                                            />
                                          )}
                                          {activeView === "effects" && (
                                            <SoundEffectsPage
                                              analysis={bridge}
                                              files={files}
                                              generation={bridge}
                                              library={soundEffects}
                                              session={playbackSession}
                                              onMention={(id) => mention({ type: SOUND_MENTION_TYPE, id, label: id })}
                                              onOpenContent={() =>
                                                setView("content")}
                                              onShowSong={() =>
                                                setView("song")}
                                            />
                                          )}
                                          {activeView === "agent" && (
                                            <ProjectAgentPage project={project} resourcesService={resources} mcpService={agentLibrary.project.mcp} mcpRuntime={mcpServices.runtime.snapshot()} />
                                          )}
                                          {AppShellViews.isGlobal(activeView) && (
                                            <AppGlobalPage bridge={bridge} mcpServer={mcpServer} piRuntime={piRuntime} playback={playbackSession} plugins={plugins} view={activeView} />
                                          )}
                                        </div>
                                      )}
                                    </ResizablePanel>
                                    <ResizableHandle
                                      aria-label={t("home:bootstrap.chatSeparator")}
                                      className={cn("w-1.5 bg-foreground/15 hover:bg-foreground/35 focus-visible:bg-foreground/35", !assistant.open && "hidden")}
                                    />
                                    <ResizablePanel
                                      collapsedSize={0}
                                      collapsible
                                      defaultSize="32%"
                                      maxSize="55%"
                                      minSize="380px"
                                      panelRef={assistant.panelRef}
                                      onResize={(size) => assistant.onResize(size.inPixels)}
                                    >
                                      <div
                                        className={cn("h-full min-w-0 bg-card transition-shadow duration-150", fileDrop === "chat" && "ring-2 ring-primary/60 ring-inset")}
                                        data-file-drop="chat"
                                        {...(assistant.open ? {} : { inert: true })}
                                      >
                                        {archived && (
                                          <ArchivedChatsPanel
                                            store={chats.store}
                                            projectId={project.id}
                                            revision={chats.revision}
                                            onRestored={chats.markRestored}
                                            onClose={() => setArchived(false)}
                                          />
                                        )}
                                        {!archived && (
                                          <ProjectChatPanel
                                            projectId={project.id}
                                            projectName={project.name}
                                            mentionItems={songMentions}
                                            focusChips={songChips}
                                            onRemoveFocusChip={removeFocusChip}
                                            focus={songFocus}
                                            store={chats.store}
                                            runner={chatRunner}
                                            providerRegistry={piRuntime.providerRegistry}
                                            onOpenAiSettings={() => setView("providers")}
                                            onOpenArchivedChats={() => setArchived(true)}
                                            restoredChatToken={chats.restoredToken}
                                            onAudition={() => void playbackSession.auditionToggle()}
                                            onAuditionBefore={(revision) => void playbackSession.auditionBefore(revision)}
                                            onAuditionAfter={(revision) => void playbackSession.auditionAfter(revision)}
                                            onLoopRange={(fromFrame, toFrame) => void playbackSession.loopFrames(fromFrame, toFrame)}
                                            onUndo={undo}
                                            readClipboardImage={() => bridge.readClipboardImage()}
                                            onRegisterAttachmentDrop={attachments.registerDrop}
                                            pickChatAttachments={attachments.pick}
                                            onRegisterQuickAsk={registerQuickAsk}
                                            onRegisterMention={workspace.registerMention}
                                            attachmentFiles={workspace.attachments}
                                            mcpServer={mcpServer}
                                            onOpenMcpSettings={() => setView("mcp")}
                                            inquiries={inquiries}
                                            auditionSession={playbackSession}
                                          />
                                        )}
                                      </div>
                                    </ResizablePanel>
                                  </ResizablePanelGroup>
                                )}
                              />
                            </div>
                          </div>
                        )}
                        {opening.phase !== "switch" && opening.name !== null && (
                          <ProjectOpeningOverlay name={opening.name} phase={opening.phase} progress={opening.progress} tracks={opening.tracks} onSkip={opening.skip} />
                        )}
                        <RecommendedPacksDialog packs={offeredPacks.packs} title={offeredPacks.title} onClose={() => setOfferedPacks({ title: "", packs: [] })} />
                        <SongNameDialog song={project?.songs.find((entry) => entry.id === renaming) ?? null} onClose={() => setRenaming(null)} onRename={songCommands.rename} />
                        {about && <AboutDialog version={appInfo.version} onClose={() => setAbout(false)} />}
                        {logs && <LogViewerDialog bridge={bridge} providerRegistry={piRuntime.providerRegistry} onClose={() => setLogs(false)} />}
                        <WindowResizeGrips bridge={bridge} projectActive={project !== null} platform={appInfo.platform} />
                        <div aria-hidden="true" className="nodaw-drag-shield" />
                      </div>
                    </TipsProvider>
                  </SongsExportProvider>
                </SongMetadataProvider>
              </EditLockProvider>
            </TakeClipsContext.Provider>
          </AssistantFilesContext.Provider>
        </GearContext.Provider>
      </StudioSetupProvider>
    </PluginsContext.Provider>
  );
}
