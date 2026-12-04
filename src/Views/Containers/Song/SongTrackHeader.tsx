import { AudioLines, GripVertical, Layers, PanelBottomOpen, Puzzle, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { memo, type MouseEvent, useCallback, useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";
import { PluginEffectTargets } from "@/Application/Plugins/Models/PluginEffectTargets";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { TrackBadge } from "@/Views/Components/Instruments/TrackBadge";
import { Button } from "@/Views/Components/Ui/button";
import { ContextMenu, ContextMenuTrigger } from "@/Views/Components/Ui/context-menu";
import { Slider } from "@/Views/Components/Ui/slider";
import { useSliderDraft } from "@/Views/Hooks/App/useSliderDraft";
import { cn } from "@/Views/Lib/Cn/cn";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import { SONG_BOARD_TRACK_HEADER_WIDTH } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import { SONG_TRACK_LEVEL_MARKS, SONG_TRACK_LEVEL_RANGE, SONG_TRACK_LEVEL_TICKS } from "@/Views/Models/Song/Config/SongTrackHeaderConfig";
import { SOUND_SWAP_FAMILIES } from "@/Views/Models/Song/Config/SoundSwapPickerConfig";
import { SOUND_SWAP_SOURCE_DOTS } from "@/Views/Models/Song/Config/SoundSwapSourceStyles";
import type { SongDragHandle } from "@/Views/Models/Song/Interfaces/SongDragHandle";
import { DecibelLabel } from "@/Views/Models/Song/Models/DecibelLabel";
import { PanLabel } from "@/Views/Models/Song/Models/PanLabel";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongBoardRowHeight } from "@/Views/Models/Song/Models/SongBoardRowHeight";
import type { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";
import type { SongBoardRow } from "@/Views/Models/Song/Types/SongBoardRow";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

import { LevelMeter } from "./LevelMeter";
import { SongTrackCompactMarks } from "./SongTrackCompactMarks";
import { SongTrackEffects } from "./SongTrackEffects";
import { SongTrackMenu } from "./SongTrackMenu";
import { TrackGearBadge } from "./TrackGearBadge";
import { TrackRenderAheadBadge } from "./TrackRenderAheadBadge";

const LEVEL_MARKS = SliderTicks.decibels(SONG_TRACK_LEVEL_TICKS, SONG_TRACK_LEVEL_MARKS);
const LEVEL_NOTCHES = LEVEL_MARKS.map(({ value }) => ({ value }));

export interface SongTrackHeaderProps
{
  readonly row: SongBoardRow;
  readonly selected: boolean;
  readonly muted: boolean;
  readonly soloed: boolean;
  readonly telemetry: PlaybackTelemetryStore;
  readonly meterSlot: number;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly canAddLayer: boolean;
  readonly onSelect: (track: string) => void;
  readonly onToggleMute: (track: string, muted: boolean) => void;
  readonly onToggleSolo: (track: string, solo: boolean) => void;
  readonly onSetLevel: (track: string, level: number) => void;
  readonly onPreviewLevel?: ((track: string, deltaDb: number | null) => void) | undefined;
  readonly onMove: (track: string, direction: -1 | 1) => void;
  readonly onAddLayer: (track: string) => void;
  readonly onRemoveLayer: (name: string) => void;
  readonly onClearClips: (track: string) => void;
  readonly onRemoveTrack: (track: string) => void;
  readonly onDuplicateTrack: (track: string) => void;
  readonly onExportTrack?: ((track: string) => void) | undefined;
  readonly onAutomate: (track: string, target: string) => void;
  readonly score: Score;
  readonly soundWarning?: RenderPlanWarning | null;
  readonly onShowSound: (track: string) => void;
  readonly soloedOut: boolean;
  readonly dragHandle?: SongDragHandle;
  readonly effectsFocus: SongEffectsFocus;
  readonly onEffects: (commands: readonly ScoreCommand[]) => void;
  readonly compact?: boolean;
}

function fromControl(event: MouseEvent<HTMLElement>): boolean
{
  const target = event.target;

  if (!(target instanceof Element) || !event.currentTarget.contains(target)) {
    return true;
  }

  return target.closest("button, input, [role='slider'], [data-track-control]") !== null;
}

export const SongTrackHeader = memo(function SongTrackHeader({
  row,
  selected,
  muted,
  soloed,
  telemetry,
  meterSlot,
  canMoveUp,
  canMoveDown,
  canAddLayer,
  onSelect,
  onToggleMute,
  onToggleSolo,
  onSetLevel,
  onPreviewLevel,
  onMove,
  onAddLayer,
  onRemoveLayer,
  onClearClips,
  onRemoveTrack,
  onDuplicateTrack,
  onExportTrack,
  onAutomate,
  score,
  soundWarning = null,
  onShowSound,
  soloedOut,
  dragHandle,
  effectsFocus,
  onEffects,
  compact = false,
}: SongTrackHeaderProps) {
  const { t } = useTranslation("home");
  const content = useContext(ContentContext)?.catalog ?? ContentCatalog.EMPTY;
  const { locked } = useEditLock();
  const tone = SongRolePalette.tone(row.role);
  const level = useSliderDraft(row.mixLevel, (value) => onSetLevel(row.id, value), (value) => onPreviewLevel?.(row.id, value === null ? null : value - row.mixLevel));
  const levelText = t("bootstrap.boardLevelValue", { value: DecibelLabel.format(level.value) });
  const instrument = useMemo(() => SoundSwapModel.describe(score, row.id, content), [content, row.id, score]);
  const played = useMemo(() => TrackInstrument.of({ sound: row.take?.stem ?? row.sound, role: row.role, name: row.name }, content), [content, row.name, row.role, row.sound, row.take]);
  const isPlugin = row.sound.startsWith("plugin/");
  const index = usePlugins()?.services.index ?? null;
  const pluginTargets = useMemo(() => (index === null ? [] : PluginEffectTargets.of(score, row.id, index)), [index, row.id, score]);
  const automated = useMemo(() => [...new Set(score.automation.filter((lane) => lane.track === row.id).map((lane) => lane.target))], [row.id, score]);

  const effectTargets = useMemo(() => [...FxParamTarget.targets(score.effects.find((chain) => chain.target === row.id)), ...pluginTargets.map((entry) => entry.target)], [
    pluginTargets,
    row.id,
    score,
  ]);

  const targetNames = useMemo(() => new Map(pluginTargets.map((entry) => [entry.target, entry.name])), [pluginTargets]);
  const changeSound = useCallback(() => onShowSound(row.id), [onShowSound, row.id]);
  const move = useCallback((direction: -1 | 1) => onMove(row.id, direction), [onMove, row.id]);
  const origin = instrument?.pack ?? (instrument !== null && SOUND_SWAP_FAMILIES.has(instrument.family) ? t(`bootstrap.soundFamily.${instrument.family}`) : null);

  const meter = (
    <LevelMeter
      axis={compact ? "horizontal" : "vertical"}
      className={compact ? "h-1 w-full" : "my-2.5 mr-2 w-1.5"}
      label={t("bootstrap.boardMeter", { name: row.name })}
      slot={meterSlot}
      telemetry={telemetry}
      testId={`song-meter-${row.id}`}
    />
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn(
            "group/track sticky left-0 z-10 flex shrink-0 cursor-pointer border-r bg-card transition-colors hover:bg-[color-mix(in_oklab,var(--accent)_40%,var(--card))]",
            selected && "bg-accent hover:bg-accent",
            (muted || soloedOut) && "*:opacity-60",
          )}
          data-testid={`song-track-${row.id}`}
          style={{ width: SONG_BOARD_TRACK_HEADER_WIDTH, height: SongBoardRowHeight.of(row, compact) }}
          onClick={(event) => {
            if (!fromControl(event)) {
              onSelect(row.id);
            }
          }}
        >
          {dragHandle === undefined && <span aria-hidden="true" className={cn("ml-4 w-0.5 shrink-0 opacity-60", tone.solid)} />}
          {dragHandle !== undefined && (
            <span
              ref={dragHandle.ref}
              aria-disabled={dragHandle.disabled}
              aria-label={t("bootstrap.boardDragTrack", { name: row.name })}
              className={cn(
                "relative flex w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground transition-colors hover:text-foreground active:cursor-grabbing",
                dragHandle.dragging && "cursor-grabbing text-foreground",
                dragHandle.disabled && "cursor-default text-muted-foreground/40 hover:text-muted-foreground/40",
              )}
              data-testid={`song-track-grip-${row.id}`}
              data-track-control
              role="button"
              {...dragHandle.listeners}
            >
              <span aria-hidden="true" className={cn("absolute inset-0 opacity-15", tone.solid)} />
              <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-1", tone.solid)} />
              <GripVertical aria-hidden="true" className="relative size-3.5" />
            </span>
          )}
          <div className={cn("flex min-w-0 flex-1 flex-col gap-1 pr-2.5 pl-3", compact ? "justify-center py-1" : "py-2")}>
            <div className="flex h-6 min-w-0 items-center gap-1.5">
              {row.layer && (
                <span
                  className="flex shrink-0 items-center gap-0.5 rounded bg-muted px-1 text-[10px] font-medium text-muted-foreground tabular-nums"
                  title={t("bootstrap.boardLayerTitle", { level: row.level ?? 1 })}
                >
                  <Layers aria-hidden="true" className="size-2.5" />
                  {t("bootstrap.boardLayerLevel", { level: row.level ?? 1 })}
                </span>
              )}
              <TrackBadge instrument={played} role={row.role} testId={`song-track-instrument-${row.id}`} />
              <span className={cn("min-w-0 flex-1 truncate text-sm leading-tight font-semibold", row.layer && "font-medium text-muted-foreground")}>{row.name}</span>
              <div className="flex shrink-0 items-center gap-1" data-track-control>
                <button
                  aria-label={t("bootstrap.boardLevelReset", { name: row.name, value: levelText })}
                  className={cn(
                    "h-5 w-14 rounded px-1 text-right text-[11px] text-muted-foreground tabular-nums transition-colors hover:bg-foreground/5",
                    level.dragging && "bg-primary text-primary-foreground hover:bg-primary",
                  )}
                  data-testid={`song-track-level-${row.id}`}
                  type="button"
                  onDoubleClick={() => onSetLevel(row.id, 0)}
                >
                  {levelText}
                </button>
                {compact && <SongTrackCompactMarks automated={automated.length} effects={row.effects} focus={effectsFocus} track={row.id} />}
                {!compact && (
                  <span
                    aria-label={t("bootstrap.boardPan", { value: PanLabel.format(row.mixPan) })}
                    className="flex h-5 items-center rounded bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular-nums"
                  >
                    {PanLabel.format(row.mixPan)}
                  </span>
                )}
                {!compact && row.macroCount > 0 && (
                  <span
                    aria-label={t("bootstrap.boardMacros", { count: row.macroCount })}
                    className="flex h-5 items-center gap-0.5 rounded bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular-nums"
                  >
                    <SlidersHorizontal aria-hidden="true" className="size-3" />
                    {row.macroCount}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  aria-label={t("bootstrap.boardMute", { name: row.name })}
                  aria-pressed={muted}
                  className={cn(
                    "size-6 rounded-md border bg-background text-[11px] font-bold text-muted-foreground shadow-xs",
                    muted && "border-warning bg-warning text-warning-foreground hover:bg-warning/90 hover:text-warning-foreground",
                  )}
                  size="icon"
                  type="button"
                  variant="ghost"
                  onClick={() => onToggleMute(row.id, !muted)}
                >
                  M
                </Button>
                <Button
                  aria-label={t("bootstrap.boardSolo", { name: row.name })}
                  aria-pressed={soloed}
                  className={cn(
                    "size-6 rounded-md border bg-background text-[11px] font-bold text-muted-foreground shadow-xs",
                    soloed && "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground",
                  )}
                  size="icon"
                  type="button"
                  variant="ghost"
                  onClick={() => onToggleSolo(row.id, !soloed)}
                >
                  S
                </Button>
              </div>
            </div>
            {row.take !== null && (
              <div
                className={cn("flex min-w-0 items-center gap-2 rounded-md border border-dashed bg-background px-2 text-xs", compact ? "h-6" : "h-7")}
                data-testid={`song-track-take-${row.id}`}
                title={t("bootstrap.boardTakeTrack", { take: row.take.label, stem: row.take.stem })}
              >
                <AudioLines aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{row.take.label}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{t(`files.take.sources.${row.take.stem}`)}</span>
              </div>
            )}
            {row.take === null && (
              <button
                aria-label={t("bootstrap.boardChangeSoundOf", { name: row.name, sound: row.sound })}
                className={cn(
                  "group/sound flex min-w-0 items-center gap-2 rounded-md border bg-background px-2 text-left text-xs shadow-xs transition-[color,background-color,border-color,opacity] outline-none hover:border-foreground/25 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                  compact ? "h-6" : "h-7",
                  soundWarning !== null && "border-warning/60",
                )}
                data-testid={`song-track-sound-${row.id}`}
                data-tip-anchor="track-sound"
                data-tip-key={row.id}
                disabled={locked}
                title={soundWarning === null ? t("bootstrap.boardChangeSound") : `${soundWarning.message}\n${t("bootstrap.boardChangeSound")}`}
                type="button"
                onClick={() => onShowSound(row.id)}
              >
                {isPlugin && <Puzzle aria-label={t("plugins:track.badge")} className="size-3.5 shrink-0 text-primary" data-testid={`song-track-plugin-${row.id}`} />}
                {!isPlugin && instrument !== null && <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", SOUND_SWAP_SOURCE_DOTS[instrument.source])} />}
                {row.gear !== null && <TrackGearBadge gear={row.gear} track={row.id} />}
                <TrackRenderAheadBadge track={row.id} />
                {soundWarning !== null && <TriangleAlert aria-label={t("bootstrap.boardSoundMissing")} className="size-3.5 shrink-0 text-warning" data-testid={`song-track-sound-missing-${row.id}`} />}
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{row.sound === "" ? t("bootstrap.boardNoSound") : (instrument?.name ?? row.sound)}</span>
                {soundWarning !== null && <span className="shrink-0 text-[11px] font-medium text-warning">{t("bootstrap.boardSoundMissing")}</span>}
                {soundWarning === null && origin !== null && <span className="max-w-[38%] shrink-0 truncate text-[11px] text-muted-foreground">{origin}</span>}
                <PanelBottomOpen
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover/sound:text-foreground"
                />
              </button>
            )}
            <div className={compact ? "flex min-w-0 flex-col gap-1" : "contents"}>
              <Slider
                aria-label={t("bootstrap.boardLevel", { name: row.name })}
                aria-valuetext={levelText}
                className={compact ? "min-h-4" : "mb-2 min-h-4"}
                data-track-control
                marks={compact ? LEVEL_NOTCHES : LEVEL_MARKS}
                max={SONG_TRACK_LEVEL_RANGE.max}
                min={SONG_TRACK_LEVEL_RANGE.min}
                step={SONG_TRACK_LEVEL_RANGE.step}
                {...level.sliderProps}
              />
              {compact && meter}
            </div>
            {!compact && <SongTrackEffects effects={row.effects} focus={effectsFocus} track={row.id} onEffects={onEffects} />}
          </div>
          {!compact && meter}
        </div>
      </ContextMenuTrigger>
      <SongTrackMenu
        canAddLayer={canAddLayer}
        canMoveDown={canMoveDown}
        canMoveUp={canMoveUp}
        row={row}
        onAddLayer={onAddLayer}
        onChangeSound={changeSound}
        onClearClips={onClearClips}
        onMove={move}
        onRemoveLayer={onRemoveLayer}
        onRemoveTrack={onRemoveTrack}
        onDuplicateTrack={onDuplicateTrack}
        {...(onExportTrack === undefined ? {} : { onExportTrack })}
        automated={automated}
        effectTargets={effectTargets}
        targetNames={targetNames}
        onAutomate={onAutomate}
      />
    </ContextMenu>
  );
});
