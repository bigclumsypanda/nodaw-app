import { Boxes, ChevronDown, ChevronsDownUp, Download, FileMusic, FileText, Gamepad2, Layers, Package, Pause, Play, Repeat, Sparkles, Square, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { Button } from "@/Views/Components/Ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { SHOW_AB_COMPARISON } from "@/Views/Config/AppConfig/Config/HiddenFeatures";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SongTransportBarProps } from "@/Views/Models/Song/Interfaces/SongTransportBarProps";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import type { SongExportBlock } from "@/Views/Models/Song/Types/SongExportBlock";

import { EditLockChip } from "./EditLockChip";
import { ExportMenuItem } from "./ExportMenuItem";
import { LevelMeter } from "./LevelMeter";
import { PluginLoadingChip } from "./PluginLoadingChip";
import { SongAudioTools } from "./SongAudioTools";
import { TransportAudition } from "./TransportAudition";
import { TransportKeyControl } from "./TransportKeyControl";
import { TransportMeterControl } from "./TransportMeterControl";
import { TransportPosition } from "./TransportPosition";
import { TransportTempoControl } from "./TransportTempoControl";

function MasterMeter({ telemetry, label, hint }: { readonly telemetry: PlaybackTelemetryStore; readonly label: string; readonly hint: string })
{
  const bars = (["masterLeft", "masterRight"] as const).map((slot) => <LevelMeter key={slot} axis="horizontal" className="h-1.5 w-20" slot={slot} telemetry={telemetry} />);

  return (
    <div aria-label={label} className="flex flex-col gap-1" data-testid="master-meter" role="img" title={hint}>
      {bars}
    </div>
  );
}

export function SongTransportBar({
  playing,
  canPlay,
  telemetry,
  header,
  onHeaderChange,
  looping,
  canLoop,
  loopRangeLabel,
  loudness,
  loopExportBlock,
  songExportBlock,
  canPin,
  audition,
  onAudition,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onStopLoop,
  exportingSong,
  onExportSongMp3,
  onExportLoop,
  onExportStems,
  onExportMasteredStems,
  onExportMidi,
  onExportGame,
  onExportDawproject,
  onExportReaper,
  onCollectProject,
  onPinRender,
  compact,
  onToggleCompact,
  audioTools,
}: SongTransportBarProps)
{
  const { t } = useTranslation("home");

  const blocked = (block: SongExportBlock | null, item: "export" | "game" = "export"): string | null =>
    block === null ? null : t(`bootstrap.exportBlocked.${block === "loop" && item === "game" ? "gameLoop" : block}`);

  return (
    <div className="@container shrink-0 border-b bg-background">
      <div aria-label={t("bootstrap.transportLabel")} className="flex h-12 flex-nowrap items-center gap-2 px-3" data-testid="song-transport" role="toolbar">
        <Button
          aria-label={playing ? t("bootstrap.transportPause") : t("bootstrap.transportPlay")}
          className="size-9 shrink-0 rounded-md shadow-sm [&_svg:not([class*='size-'])]:size-[18px]"
          disabled={!canPlay}
          size="icon"
          title={canPlay ? undefined : t("bootstrap.transportEmpty")}
          type="button"
          onClick={onTogglePlay}
        >
          {playing ? <Pause className="fill-current" /> : <Play className="translate-x-px fill-current" />}
        </Button>
        <TooltipIconButton className="size-8 shrink-0" label={t("bootstrap.transportStop")} variant="ghost" onClick={onStop}>
          <Square className="fill-current" />
        </TooltipIconButton>
        <TransportPosition telemetry={telemetry} />
        <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-border" />
        <div className="flex shrink-0 items-center gap-1">
          <TooltipIconButton
            aria-pressed={looping}
            className={cn("size-8", looping && "bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary")}
            disabled={!looping && !canLoop}
            label={looping ? t("bootstrap.transportLoopStop") : t("bootstrap.transportLoopToggle")}
            onClick={onToggleLoop}
          >
            <Repeat />
          </TooltipIconButton>
          {looping && loopRangeLabel !== "" && (
            <span
              className="flex h-7 max-w-56 min-w-0 animate-in items-center gap-1 rounded-md border border-primary/30 bg-primary/10 pr-0.5 pl-2 text-xs font-medium text-primary fade-in-0 duration-150"
              data-testid="transport-loop-range"
              title={loopRangeLabel}
            >
              <span className="truncate tabular-nums">{loopRangeLabel}</span>
              <button
                aria-label={t("bootstrap.transportLoopStop")}
                className="flex size-6 shrink-0 items-center justify-center rounded-sm outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring"
                data-testid="transport-loop-stop"
                type="button"
                onClick={onStopLoop}
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 text-xs @max-3xl:hidden">
          <TransportTempoControl tempo={header.tempo} onChange={(tempo) => onHeaderChange({ tempo })} />
          <TransportKeyControl mode={header.keyMode} tonic={header.keyTonic} onChange={onHeaderChange} />
          <TransportMeterControl den={header.meterDen} num={header.meterNum} onChange={onHeaderChange} />
        </div>
        <TooltipIconButton
          aria-pressed={compact}
          className={cn("size-8 shrink-0", compact && "bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary")}
          data-testid="transport-compact"
          label={compact ? t("bootstrap.transportCompactOff") : t("bootstrap.transportCompactOn")}
          onClick={onToggleCompact}
        >
          <ChevronsDownUp />
        </TooltipIconButton>
        <EditLockChip />
        <PluginLoadingChip />
        {audioTools !== null && audioTools !== undefined && (
          <div className="ml-auto flex shrink-0 justify-center">
            <SongAudioTools view={audioTools} />
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <div className={cn("flex items-center gap-2 pr-1 @max-4xl:hidden", audioTools !== null && audioTools !== undefined && "@max-6xl:hidden")}>
            <MasterMeter hint={t("bootstrap.transportLoudnessPendingHint")} label={t("bootstrap.transportMasterMeter")} telemetry={telemetry} />
            {loudness !== null && (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums" data-testid="transport-loudness">
                {loudness}
              </span>
            )}
          </div>
          {SHOW_AB_COMPARISON && <TransportAudition canPin={canPin} state={audition} onPlaySide={onAudition} onTogglePin={onPinRender} />}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label={t("bootstrap.exportMenu")}
                className="h-8 gap-1.5 px-2.5"
                data-tip-anchor="export"
                disabled={loopExportBlock !== null && songExportBlock !== null}
                type="button"
                variant="outline"
              >
                <Download aria-hidden="true" />
                <span className="@max-5xl:hidden">{t("bootstrap.exportMenu")}</span>
                <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <ExportMenuItem blocked={blocked(exportingSong ? "exporting" : songExportBlock)} icon={FileMusic} label={t("bootstrap.exportSongMp3")} onSelect={onExportSongMp3} />
              <ExportMenuItem blocked={blocked(loopExportBlock)} icon={Repeat} label={t("bootstrap.exportLoop")} onSelect={onExportLoop} />
              <DropdownMenuSeparator />
              <ExportMenuItem blocked={blocked(songExportBlock)} icon={Layers} label={t("bootstrap.exportStems")} onSelect={onExportStems} />
              <ExportMenuItem blocked={blocked(songExportBlock)} icon={Sparkles} label={t("bootstrap.exportMasteredStems")} onSelect={onExportMasteredStems} />
              <ExportMenuItem blocked={blocked(songExportBlock)} icon={FileMusic} label={t("bootstrap.exportMidi")} onSelect={onExportMidi} />
              <ExportMenuItem blocked={blocked(loopExportBlock, "game")} icon={Gamepad2} label={t("bootstrap.exportGame")} onSelect={onExportGame} />
              <DropdownMenuSeparator />
              <ExportMenuItem blocked={blocked(songExportBlock)} icon={Boxes} label={t("bootstrap.exportDawproject")} onSelect={onExportDawproject} />
              <ExportMenuItem blocked={blocked(songExportBlock)} icon={FileText} label={t("bootstrap.exportReaper")} onSelect={onExportReaper} />
              <ExportMenuItem blocked={null} icon={Package} label={t("bootstrap.collectProject")} onSelect={onCollectProject} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
