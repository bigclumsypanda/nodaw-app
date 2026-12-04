import { AudioLines, TriangleAlert, Volume2, VolumeX } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { Switch } from "@/Views/Components/Ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { useModelObtainable } from "@/Views/Hooks/Content/useModelObtainable";
import { type AudioClipPanelState, useAudioClipPanel } from "@/Views/Hooks/Song/useAudioClipPanel";
import { cn } from "@/Views/Lib/Cn/cn";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import { AUDIO_CLIP_PANEL } from "@/Views/Models/Song/Config/AudioClipConfig";
import type { AudioClipView } from "@/Views/Models/Song/Types/AudioClipView";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { ClipNumberStepper } from "./ClipNumberStepper";
import { DrawerCard } from "./DrawerCard";
import { TakeBarsStrip } from "./TakeBarsStrip";

const STATUS_TONES: Readonly<Record<AudioClipView["status"], string>> = {
  ready: "bg-success",
  failed: "bg-destructive",
  missing: "bg-destructive",
  refused: "bg-destructive",
  reading: "bg-warning",
  preparing: "bg-warning",
  waitingClean: "bg-warning",
};

type Edit = (params: Readonly<Record<string, string | number>>, remove?: readonly string[]) => void;

function SwitchRow({ label, checked, disabled, onChange }: { readonly label: string; readonly checked: boolean; readonly disabled: boolean; readonly onChange: (on: boolean) => void })
{
  return (
    <label className="flex items-center justify-between gap-3 text-xs">
      <span>{label}</span>
      <Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}

function SourceRow({ view, panel, locked, edit, onError }: {
  readonly view: AudioClipView;
  readonly panel: AudioClipPanelState;
  readonly locked: boolean;
  readonly edit: Edit;
  readonly onError: (error: string | null) => void;
})
{
  const { t } = useTranslation("home");
  const { separation } = panel;
  const canGetPack = useModelObtainable("vocal-separation");

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-md bg-primary/10 text-primary">
        <AudioLines className="size-4" />
      </span>
      <Select disabled={locked} value={view.file} onValueChange={(file) => onError(panel.play(file, view.stem))}>
        <SelectTrigger aria-label={t("bootstrap.audioClip.take")} className="h-8 w-56" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {panel.takes.map((take) => <SelectItem key={take.id} value={take.id}>{take.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select disabled={locked} value={view.stem} onValueChange={(stem) => onError(panel.play(view.file, stem))}>
        <SelectTrigger aria-label={t("bootstrap.audioClip.stem")} className="h-8 w-32" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {AUDIO_CLIP_PANEL.stems.map((stem) => <SelectItem key={stem} value={stem}>{t(`files.take.sources.${stem}`)}</SelectItem>)}
        </SelectContent>
      </Select>
      {view.stem === "vocals" && (
        <ToggleGroup
          aria-label={t("bootstrap.audioClip.separation")}
          disabled={locked}
          size="sm"
          type="single"
          value={view.separation}
          variant="outline"
          onValueChange={(value) => value !== "" && edit(value === "auto" ? {} : { separation: value }, value === "auto" ? ["separation"] : [])}
        >
          {(["auto", "clean", "fast"] as const).map((value) => <ToggleGroupItem key={value} className="px-2.5 text-xs" value={value}>{t(`bootstrap.audioClip.separations.${value}`)}</ToggleGroupItem>)}
        </ToggleGroup>
      )}
      {view.stem === "vocals" && separation.noPack && canGetPack && (
        <Button className="h-7 px-2 text-xs" size="sm" variant="link" onClick={panel.openContent}>
          {t("bootstrap.audioClip.getPack")}
        </Button>
      )}
      <Badge className="gap-1.5 font-normal" data-testid="audio-clip-separation" variant={separation.busy ? "secondary" : "outline"}>
        <span aria-hidden="true" className={cn("size-1.5 rounded-full", STATUS_TONES[view.status])} />
        {t(`bootstrap.audioClip.${separation.label}`, { percent: separation.percent })}
      </Badge>
      <Button
        aria-pressed={view.muted}
        className={cn("ml-auto h-8 gap-1.5 px-2.5 text-xs", view.muted && "bg-accent text-accent-foreground")}
        data-testid="audio-clip-mute"
        disabled={locked}
        size="sm"
        variant="outline"
        onClick={() => edit(view.muted ? {} : { mute: "on" }, view.muted ? ["mute"] : [])}
      >
        {view.muted ? <VolumeX aria-hidden="true" className="size-3.5" /> : <Volume2 aria-hidden="true" className="size-3.5" />}
        {t(view.muted ? "bootstrap.audioClip.muted" : "bootstrap.audioClip.mute")}
      </Button>
    </div>
  );
}

function BarsCard({ view, panel, locked, edit }: { readonly view: AudioClipView; readonly panel: AudioClipPanelState; readonly locked: boolean; readonly edit: Edit })
{
  const { t } = useTranslation("home");

  const at = (
    <>
      <ClipNumberStepper disabled={locked} label={t("bootstrap.audioClip.at")} max={Math.max(1, view.sectionBars)} min={1} value={view.at} onCommit={(value) => edit({ at: value })} />
      <ClipNumberStepper
        disabled={locked}
        label={t("bootstrap.audioClip.beat")}
        max={Math.max(1, view.beats)}
        min={1}
        value={view.beat}
        onCommit={(beat) => edit(beat === 1 ? {} : { beat }, beat === 1 ? ["beat"] : [])}
      />
    </>
  );

  if (view.asIs) {
    return (
      <DrawerCard className="min-w-0" hint={t("bootstrap.audioClip.asIs")} title={t("bootstrap.audioClip.barsCard")}>
        <div className="flex flex-wrap items-end gap-3">
          <ClipNumberStepper
            decimals
            disabled={locked}
            label={t("bootstrap.audioClip.offset")}
            max={3_600}
            min={0}
            step={0.5}
            unit="s"
            value={view.offset}
            onCommit={(offset) => edit(offset === 0 ? {} : { offset }, offset === 0 ? ["offset"] : [])}
          />
          <ClipNumberStepper
            disabled={locked}
            label={t("bootstrap.audioClip.songBars")}
            max={512}
            min={0}
            value={view.bars}
            onCommit={(bars) => edit(bars === 0 ? {} : { bars }, bars === 0 ? ["bars"] : [])}
          />
          {at}
        </div>
      </DrawerCard>
    );
  }

  return (
    <DrawerCard className="min-w-0" title={t("bootstrap.audioClip.barsCard")}>
      {view.takeBars !== null && (
        <TakeBarsStrip
          bars={view.bars}
          disabled={locked}
          file={view.file}
          from={view.from}
          stem={view.stem}
          takeBars={view.takeBars}
          onChange={(from, bars) => edit({ from, bars })}
        />
      )}
      {panel.sections.length > 0 && (
        <div aria-label={t("bootstrap.audioClip.sections")} className="flex flex-wrap gap-1" role="group">
          {panel.sections.map((section) => {
            const chosen = section.startBar === view.from && section.bars === view.bars;

            return (
              <Button
                key={`${section.name}-${section.startBar}`}
                className="h-6 px-2 text-[11px]"
                disabled={locked}
                size="sm"
                variant={chosen ? "secondary" : "outline"}
                onClick={() => edit({ from: section.startBar, bars: section.bars })}
              >
                {t("bootstrap.audioClip.section", { name: section.name, from: section.startBar, to: section.startBar + section.bars - 1 })}
              </Button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <ClipNumberStepper disabled={locked} label={t("bootstrap.audioClip.from")} max={view.takeBars ?? 10_000} min={1} value={view.from} onCommit={(from) => edit({ from })} />
        <ClipNumberStepper
          disabled={locked}
          label={t("bootstrap.audioClip.bars")}
          max={view.takeBars === null ? 512 : Math.max(1, view.takeBars - view.from + 1)}
          min={1}
          value={view.bars}
          onCommit={(bars) => edit({ bars })}
        />
        {at}
        {view.takeBars !== null && <span className="pb-1.5 text-[11px] text-muted-foreground">{t("bootstrap.audioClip.takeBars", { bars: view.takeBars })}</span>}
      </div>
    </DrawerCard>
  );
}

function PitchCard({ view, locked, edit }: { readonly view: AudioClipView; readonly locked: boolean; readonly edit: Edit })
{
  const { t } = useTranslation("home");
  const auto = view.autoSemitones === null ? "" : ` (${view.autoSemitones > 0 ? "+" : ""}${view.autoSemitones})`;

  const warp = (on: boolean): void => {
    if (!on) {
      edit({ warp: "off" });

      return;
    }

    edit(view.asIs ? { from: 1, bars: Math.min(view.takeBars ?? 1, 512) } : {}, view.asIs ? ["warp", "offset"] : ["warp"]);
  };

  return (
    <DrawerCard className="min-w-0" title={t("bootstrap.audioClip.pitchCard")}>
      <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
        {t("bootstrap.audioClip.transpose")}
        <Select
          disabled={locked}
          value={view.semitones === null ? "auto" : String(view.semitones)}
          onValueChange={(value) => edit(value === "auto" ? {} : { semitones: Number(value) }, value === "auto" ? ["semitones"] : [])}
        >
          <SelectTrigger aria-label={t("bootstrap.audioClip.transpose")} className="h-8 w-full" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">{t("bootstrap.audioClip.transposeAuto", { auto })}</SelectItem>
            {AUDIO_CLIP_PANEL.semitones.map((value) => <SelectItem key={value} value={String(value)}>{t("bootstrap.audioClip.semitones", { count: value })}</SelectItem>)}
          </SelectContent>
        </Select>
      </label>
      <ToggleGroup
        aria-label={t("bootstrap.audioClip.formants")}
        className="w-full"
        disabled={locked}
        size="sm"
        type="single"
        value={view.formants}
        variant="outline"
        onValueChange={(value) => value !== "" && edit({ formants: value })}
      >
        <ToggleGroupItem className="flex-1 px-2.5 text-xs" value="keep">{t("bootstrap.audioClip.formantsKeep")}</ToggleGroupItem>
        <ToggleGroupItem className="flex-1 px-2.5 text-xs" value="shift">{t("bootstrap.audioClip.formantsShift")}</ToggleGroupItem>
      </ToggleGroup>
      <SwitchRow checked={view.warp} disabled={locked || (view.asIs && view.takeBars === null)} label={t("bootstrap.audioClip.warp")} onChange={warp} />
      <SwitchRow checked={view.reverse} disabled={locked} label={t("bootstrap.audioClip.reverse")} onChange={(on) => edit(on ? { reverse: "on" } : {}, on ? [] : ["reverse"])} />
    </DrawerCard>
  );
}

function LevelCard({ view, locked, edit, onNormalize }: { readonly view: AudioClipView; readonly locked: boolean; readonly edit: Edit; readonly onNormalize: () => void })
{
  const { t } = useTranslation("home");
  const decibels = (value: number): string => t("bootstrap.audioClip.decibels", { value: value > 0 ? `+${value}` : value });
  const milliseconds = (value: number): string => t("bootstrap.audioClip.milliseconds", { value });
  const fadeTicks = SliderTicks.labelled(AUDIO_CLIP_PANEL.fadeTicks, (value) => (value >= 1_000 ? `${value / 1_000} s` : `${value}`));

  return (
    <DrawerCard className="min-w-0" title={t("bootstrap.audioClip.levelCard")}>
      <ValueSlider
        ariaLabel={t("bootstrap.audioClip.gain")}
        disabled={locked}
        format={decibels}
        label={t("bootstrap.audioClip.gain")}
        max={12}
        min={-24}
        step={0.5}
        ticks={SliderTicks.decibels(AUDIO_CLIP_PANEL.gainTicks)}
        value={view.gain}
        onCommit={(gain) => edit(gain === 0 ? {} : { gain }, gain === 0 ? ["gain"] : [])}
      />
      <Button
        className="h-6 self-start px-2 text-[11px]"
        data-testid="audio-clip-normalize"
        disabled={locked || view.preparedPath === null}
        size="sm"
        title={t("bootstrap.audioClip.normalizeHint")}
        variant="outline"
        onClick={onNormalize}
      >
        {t("bootstrap.audioClip.normalize")}
      </Button>
      <ValueSlider
        ariaLabel={t("bootstrap.audioClip.fadeIn")}
        disabled={locked}
        format={milliseconds}
        label={t("bootstrap.audioClip.fadeIn")}
        max={AUDIO_CLIP_PANEL.maxFadeMs}
        min={0}
        step={10}
        ticks={fadeTicks}
        value={view.fadeIn}
        onCommit={(fadein) => edit({ fadein })}
      />
      <ValueSlider
        ariaLabel={t("bootstrap.audioClip.fadeOut")}
        disabled={locked}
        format={milliseconds}
        label={t("bootstrap.audioClip.fadeOut")}
        max={AUDIO_CLIP_PANEL.maxFadeMs}
        min={0}
        step={10}
        ticks={fadeTicks}
        value={view.fadeOut}
        onCommit={(fadeout) => edit({ fadeout })}
      />
    </DrawerCard>
  );
}

export function AudioClipPanel({ score, selection }: { readonly score: string; readonly selection: ClipSelection })
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const panel = useAudioClipPanel(score, selection);
  const [error, setError] = useState<string | null>(null);
  const view = panel.view;

  if (view === null) {
    return <p className="text-sm text-muted-foreground" data-testid="audio-clip-missing">{t("bootstrap.audioClip.undeclared")}</p>;
  }

  const edit: Edit = (params, remove = []) => setError(panel.edit(params, remove));
  const messages = [...(view.refusal === null ? [] : [view.refusal]), ...(view.failure === null ? [] : [view.failure]), ...view.warnings, ...(error === null ? [] : [error])];

  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto text-xs *:shrink-0" data-testid="audio-clip-panel">
      <SourceRow edit={edit} locked={locked} panel={panel} view={view} onError={setError} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] gap-3 [&>*:first-child]:col-span-full xl:grid-cols-[minmax(24rem,2fr)_minmax(15rem,1fr)_minmax(15rem,1fr)] xl:[&>*:first-child]:col-span-1">
        <BarsCard edit={edit} locked={locked} panel={panel} view={view} />
        <PitchCard edit={edit} locked={locked} view={view} />
        <LevelCard edit={edit} locked={locked} view={view} onNormalize={() => void panel.normalize().then(setError)} />
      </div>
      {messages.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-warning/30 bg-warning/5 px-3 py-2">
          {messages.map((message) => (
            <li key={message} className="flex items-start gap-1.5 text-warning" data-testid="audio-clip-warning">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              {message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
