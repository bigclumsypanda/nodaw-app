import { ArrowLeftRight, AudioLines, CopyPlus, Lock, Move, Scissors, SlidersVertical, Spline, Volume2, VolumeX } from "lucide-react";
import { useTranslation } from "react-i18next";

import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SongAudioToolsView } from "@/Views/Models/Song/Interfaces/SongAudioToolsView";
import type { AudioEditTool } from "@/Views/Models/Song/Types/AudioEditTool";
import type { AudioSnap } from "@/Views/Models/Song/Types/AudioSnap";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { SongAudioToolsMore } from "./SongAudioToolsMore";

const TOOLS: ReadonlyArray<{ readonly tool: AudioEditTool; readonly icon: typeof Move; readonly key: string }> = [
  { tool: "move", icon: Move, key: "1" },
  { tool: "slip", icon: ArrowLeftRight, key: "2" },
  { tool: "fade", icon: Spline, key: "3" },
  { tool: "gain", icon: SlidersVertical, key: "4" },
  { tool: "cut", icon: Scissors, key: "5" },
];

const SEGMENT = "h-7 min-w-7 rounded-md text-muted-foreground aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-xs";

export function SongAudioTools({ view }: { readonly view: SongAudioToolsView })
{
  const { t } = useTranslation("home");
  const lock = useEditLock();
  const { locked } = lock;
  const clip = view.clip;
  const splitReady = clip?.splitReady === true && !locked;

  return (
    <div aria-label={t("bootstrap.audioTools.label")} className="flex shrink-0 items-center gap-1 rounded-lg border bg-muted/40 py-0.5 pr-0.5 pl-2" data-testid="song-audio-tools" role="group">
      <AudioLines aria-hidden="true" className="size-3.5 text-muted-foreground" />
      <span className="mr-1 text-xs font-medium text-muted-foreground @max-5xl:hidden">{t("bootstrap.audioTools.title")}</span>
      {locked && (
        <span
          className="flex items-center gap-1 rounded-md bg-warning/15 px-1.5 py-0.5 text-[11px] text-warning"
          data-testid="song-audio-tools-locked"
          title={t(lock.agent ? "editLock.agentHint" : "editLock.playbackHint")}
        >
          <Lock aria-hidden="true" className="size-3" />
          <span className="@max-5xl:hidden">{t(lock.agent ? "bootstrap.audioTools.lockedAgent" : "bootstrap.audioTools.lockedPlayback")}</span>
        </span>
      )}
      <TooltipProvider delayDuration={300}>
        <ToggleGroup aria-label={t("bootstrap.audioTools.tool")} size="sm" type="single" value={view.tool} onValueChange={(value) => value !== "" && view.onTool(value as AudioEditTool)}>
          {TOOLS.map(({ tool, icon: Icon, key }) => (
            <Tooltip key={tool}>
              <TooltipTrigger asChild>
                <ToggleGroupItem aria-label={t(`bootstrap.audioTools.tools.${tool}`)} className={cn(SEGMENT, "relative size-7 px-0")} data-testid={`song-audio-tool-${tool}`} value={tool}>
                  <Icon aria-hidden="true" className="size-3.5" />
                  {tool === "cut" && splitReady && <span aria-hidden="true" className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" data-testid="song-audio-split-ready" />}
                </ToggleGroupItem>
              </TooltipTrigger>
              <TooltipContent className="flex max-w-64 flex-col gap-0.5">
                <span className="flex items-center gap-2 font-medium">
                  {t(`bootstrap.audioTools.tools.${tool}`)}
                  <kbd className="rounded bg-background/20 px-1 font-sans text-[10px] opacity-80">{key}</kbd>
                </span>
                <span className="opacity-80">{t(`bootstrap.audioTools.hints.${tool}`)}</span>
              </TooltipContent>
            </Tooltip>
          ))}
        </ToggleGroup>
        <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border @max-5xl:hidden" />
        <Tooltip>
          <TooltipTrigger asChild>
            <ToggleGroup
              aria-label={t("bootstrap.audioTools.snap")}
              className="@max-5xl:hidden"
              data-testid="song-audio-snap"
              size="sm"
              type="single"
              value={view.snap}
              onValueChange={(value) => value !== "" && view.onSnap(value as AudioSnap)}
            >
              {(["bar", "beat"] as const).map((snap) => (
                <ToggleGroupItem key={snap} className={cn(SEGMENT, "px-1.5 text-[11px]")} data-testid={`song-audio-snap-${snap}`} value={snap}>
                  {t(`bootstrap.audioTools.snaps.${snap}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </TooltipTrigger>
          <TooltipContent>{t("bootstrap.audioTools.snap")}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border @max-5xl:hidden" />
      <TooltipIconButton
        className="size-7 @max-5xl:hidden"
        data-testid="song-audio-duplicate"
        disabled={locked || clip?.canDuplicate !== true}
        label={t("bootstrap.audioTools.duplicate")}
        shortcut="D"
        onClick={view.onDuplicate}
      >
        <CopyPlus aria-hidden="true" className="size-3.5" />
      </TooltipIconButton>
      <TooltipIconButton
        aria-pressed={clip?.muted ?? false}
        className="size-7 aria-pressed:bg-accent aria-pressed:text-accent-foreground @max-5xl:hidden"
        data-testid="song-audio-mute"
        disabled={locked || clip === null}
        label={t(clip?.muted === true ? "bootstrap.audioTools.unmute" : "bootstrap.audioTools.mute")}
        shortcut="0"
        onClick={view.onMute}
      >
        {clip?.muted === true ? <VolumeX aria-hidden="true" className="size-3.5" /> : <Volume2 aria-hidden="true" className="size-3.5" />}
      </TooltipIconButton>
      <SongAudioToolsMore locked={locked} view={view} />
    </div>
  );
}
