import { AudioWaveform, ChevronDown, Info, Piano, SlidersVertical, Wand2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";
import { SONG_DRAWER_TABS } from "@/Application/Preferences/Config/SongDrawerTabConfig";
import type { SongDrawerTab } from "@/Application/Preferences/Types/SongDrawerTab";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/Views/Components/Ui/tabs";
import { cn } from "@/Views/Lib/Cn/cn";
import { SONG_DRAWER_COLLAPSED_HEIGHT, SONG_DRAWER_RESIZE_STEP } from "@/Views/Models/Song/Config/SongDrawerLayoutConfig";
import type { PluginTrackActions } from "@/Views/Models/Song/Interfaces/PluginTrackActions";
import type { SoundAudition } from "@/Views/Models/Song/Interfaces/SoundAudition";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongDrawerRequests } from "@/Views/Models/Song/Models/SongDrawerRequests";
import type { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import type { MixPreviewChange } from "@/Views/Models/Song/Types/MixPreviewChange";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";

import { ClipDrawer } from "./ClipDrawer";
import { DrawerEmptyState } from "./DrawerEmptyState";
import { EffectsDrawer } from "./EffectsDrawer";
import { InspectorPanel } from "./InspectorPanel";
import { MixDrawer } from "./MixDrawer";
import { SoundDrawer } from "./SoundDrawer";

export interface SongDrawerProps
{
  readonly score: string;
  readonly selection: SongSelection;
  readonly projectFiles: ProjectFileService;
  readonly plan: RenderPlan | null;
  readonly automix: AutoMixReport | null;
  readonly analysis?: Pick<AnalysisPort, "pickReference" | "measureReference">;
  readonly soundBanks?: SoundBankPort;
  readonly pluginTracks?: PluginTrackActions;
  readonly audition?: SoundAudition;
  readonly telemetry: PlaybackTelemetryStore;
  readonly trackOrder: readonly string[];
  readonly effectsFocus: SongEffectsFocus;
  readonly soundRequests?: number;
  readonly height: number;
  readonly collapsed: boolean;
  readonly initialTab?: SongDrawerTab | null;
  readonly onTabChange?: (tab: SongDrawerTab) => void;
  readonly onResize: (height: number) => void;
  readonly onToggleCollapsed: () => void;
  readonly onClose: () => void;
  readonly onSelectTrack?: (track: string) => void;
  readonly onPreviewMix?: (track: string, change: MixPreviewChange | null) => void;
  readonly onQuickAsk?: (message: string) => void;
  readonly onPreviewNote?: (track: string, pitch: number, velocity: number) => void;
}

function defaultTab(selection: SongSelection): SongDrawerTab
{
  if (selection.cell !== null) {
    return "clip";
  }

  const sectionOnly = selection.track === null && selection.part !== null;

  return sectionOnly ? "inspector" : "mix";
}

function resolveTab(tab: SongDrawerTab | null, selection: SongSelection): SongDrawerTab
{
  if (tab === "clip" && selection.cell !== null) {
    return "clip";
  }

  if (tab === "sound" && selection.track !== null) {
    return "sound";
  }

  if (tab === "mix" || tab === "inspector" || tab === "effects") {
    return tab;
  }

  return defaultTab(selection);
}

function contextLabel(selection: SongSelection): string
{
  if (selection.cell !== null) {
    const cell = selection.cell;

    return `${cell.track}@${cell.section}${cell.occurrence === null ? "" : `#${cell.occurrence}`}${cell.variant === null ? "" : `/${cell.variant}`}`;
  }

  if (selection.track !== null) {
    return selection.track;
  }

  const part = selection.part;

  if (part === null) {
    return "";
  }

  return `${part.section}#${part.occurrence}${part.variant === null ? "" : `/${part.variant}`}`;
}

export function SongDrawer({
  score,
  effectsFocus,
  soundRequests = 0,
  selection,
  projectFiles,
  plan,
  automix,
  analysis,
  soundBanks,
  pluginTracks,
  audition,
  telemetry,
  trackOrder,
  height,
  collapsed,
  initialTab = null,
  onTabChange,
  onResize,
  onToggleCollapsed,
  onClose,
  onSelectTrack,
  onPreviewMix,
  onQuickAsk,
  onPreviewNote,
}: SongDrawerProps)
{
  const { t } = useTranslation("home");
  const [tab, setTab] = useState<SongDrawerTab>(() => resolveTab(initialTab, selection));
  const appliedInitial = useRef(initialTab !== null);
  const dragStart = useRef<{ readonly y: number; readonly height: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const track = selection.track;

  useEffect(() => {
    if (appliedInitial.current || initialTab === null) {
      return;
    }

    appliedInitial.current = true;
    setTab(resolveTab(initialTab, selection));
  }, [initialTab, selection]);

  const shownCell = useRef(selection.cell);

  useEffect(() => {
    if (selection.cell === shownCell.current) {
      return;
    }

    shownCell.current = selection.cell;

    if (selection.cell !== null) {
      appliedInitial.current = true;
      setTab("clip");
    }
  }, [selection.cell]);

  const effectsShown = useSyncExternalStore(useCallback((listener: () => void) => effectsFocus.subscribe(listener), [effectsFocus]), () => effectsFocus.shown());
  const answered = useRef({ sound: soundRequests, effects: effectsShown });

  useEffect(() => {
    const next = SongDrawerRequests.tab(answered.current, { sound: soundRequests, effects: effectsShown });

    answered.current = { sound: soundRequests, effects: effectsShown };

    if (next === null) {
      return;
    }

    appliedInitial.current = true;
    setTab(next);

    if (collapsed) {
      onToggleCollapsed();
    }
  }, [collapsed, effectsShown, onToggleCollapsed, soundRequests]);

  const changeTab = (next: string): void => {
    if (!(SONG_DRAWER_TABS as readonly string[]).includes(next)) {
      return;
    }

    const resolved = next as SongDrawerTab;

    appliedInitial.current = true;
    setTab(resolved);
    onTabChange?.(resolved);
  };

  const onHandlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    dragStart.current = { y: event.clientY, height };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const onHandlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const start = dragStart.current;

    if (start === null) {
      return;
    }

    onResize(start.height - (event.clientY - start.y));
  };

  const onHandlePointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    dragStart.current = null;
    setDragging(false);

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onHandleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      onResize(height + SONG_DRAWER_RESIZE_STEP);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      onResize(height - SONG_DRAWER_RESIZE_STEP);
    }
  };

  return (
    <div
      className={cn("flex shrink-0 flex-col overflow-hidden border-t-2 border-foreground/20 bg-card shadow-[0_-4px_12px_-8px_rgb(0_0_0/0.15)] transition-colors", dragging && "border-primary")}
      data-testid="song-drawer"
      style={{ height: collapsed ? SONG_DRAWER_COLLAPSED_HEIGHT : height }}
    >
      {!collapsed && (
        <div
          aria-label={t("bootstrap.songDrawerResize")}
          aria-orientation="horizontal"
          className="group/handle flex h-4 shrink-0 cursor-row-resize items-center justify-center bg-muted/40 transition-colors hover:bg-accent data-drag-active:bg-primary/20"
          data-drag-active={dragging ? "" : undefined}
          data-testid="song-drawer-handle"
          role="separator"
          tabIndex={0}
          onKeyDown={onHandleKeyDown}
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onLostPointerCapture={onHandlePointerUp}
          onPointerCancel={onHandlePointerUp}
          onPointerUp={onHandlePointerUp}
        >
          <span
            aria-hidden="true"
            className="h-1 w-12 rounded-full bg-foreground/20 transition-colors group-hover/handle:bg-foreground/45 group-data-drag-active/handle:bg-primary"
          />
        </div>
      )}
      <Tabs className="min-h-0 flex-1 gap-0" value={tab} onValueChange={changeTab}>
        <div className="flex h-10 shrink-0 items-center gap-3 border-b px-2">
          <TabsList className="h-8 bg-transparent p-0" variant="line">
            <TabsTrigger className="h-8 min-w-28 flex-none justify-center px-3" value="clip">
              <Piano aria-hidden="true" />
              {t("bootstrap.songDrawerClip")}
            </TabsTrigger>
            <TabsTrigger className="h-8 min-w-28 flex-none justify-center px-3" value="sound">
              <AudioWaveform aria-hidden="true" />
              {t("bootstrap.songDrawerSound")}
            </TabsTrigger>
            <TabsTrigger className="h-8 min-w-28 flex-none justify-center px-3" value="effects">
              <Wand2 aria-hidden="true" />
              {t("bootstrap.songDrawerEffects")}
            </TabsTrigger>
            <TabsTrigger className="h-8 min-w-28 flex-none justify-center px-3" value="inspector">
              <Info aria-hidden="true" />
              {t("bootstrap.songDrawerInspector")}
            </TabsTrigger>
            <TabsTrigger className="h-8 min-w-28 flex-none justify-center px-3" value="mix">
              <SlidersVertical aria-hidden="true" />
              {t("bootstrap.songDrawerMix")}
            </TabsTrigger>
          </TabsList>
          {contextLabel(selection) !== "" && (
            <span className="max-w-64 truncate rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground" data-testid="song-drawer-context">
              {contextLabel(selection)}
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <TooltipIconButton
              data-testid="song-drawer-collapse"
              label={collapsed ? t("bootstrap.songDrawerExpand") : t("bootstrap.songDrawerCollapse")}
              side="top"
              onClick={onToggleCollapsed}
            >
              <ChevronDown aria-hidden="true" className={cn("transition-transform", collapsed && "rotate-180")} />
            </TooltipIconButton>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col" {...(collapsed ? { inert: true, "aria-hidden": true } : {})}>
          <TabsContent className="min-h-0 flex-1 overflow-auto" value="clip">
            {selection.cell !== null && (
              <ClipDrawer
                embedded
                onClose={onClose}
                projectFiles={projectFiles}
                score={score}
                selection={selection.cell}
                {...(onPreviewNote === undefined ? {} : { onPreviewNote })}
              />
            )}
            {selection.cell === null && <DrawerEmptyState description={t("bootstrap.songDrawerNoClip")} icon={Piano} testId="song-drawer-no-clip" title={t("bootstrap.songDrawerNoClipTitle")} />}
          </TabsContent>
          <TabsContent className="min-h-0 flex-1 overflow-auto" value="sound">
            <SoundDrawer
              projectFiles={projectFiles}
              score={score}
              track={track}
              {...(soundBanks === undefined ? {} : { soundBanks })}
              {...(pluginTracks === undefined ? {} : { pluginTracks })}
              {...(audition === undefined ? {} : { audition })}
            />
          </TabsContent>
          <TabsContent className="min-h-0 flex-1 overflow-auto" value="effects">
            <EffectsDrawer focus={effectsFocus} projectFiles={projectFiles} score={score} telemetry={telemetry} track={track} trackOrder={trackOrder} />
          </TabsContent>
          <TabsContent className="min-h-0 flex-1 overflow-auto" value="mix">
            <MixDrawer
              telemetry={telemetry}
              automix={automix}
              {...(analysis === undefined ? {} : { analysis })}
              plan={plan}
              projectFiles={projectFiles}
              score={score}
              track={track}
              tracks={trackOrder}
              effectsFocus={effectsFocus}
              {...(onSelectTrack === undefined ? {} : { onSelectTrack })}
              {...(onPreviewMix === undefined ? {} : { onPreview: onPreviewMix })}
            />
          </TabsContent>
          <TabsContent className="min-h-0 flex-1 overflow-auto" value="inspector">
            <InspectorPanel
              projectFiles={projectFiles}
              score={score}
              selection={selection}
              {...(onQuickAsk === undefined ? {} : { onQuickAsk })}
            />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
