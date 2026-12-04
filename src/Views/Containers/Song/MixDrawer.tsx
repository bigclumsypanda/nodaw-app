import { Cable } from "lucide-react";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { Button } from "@/Views/Components/Ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { useEffectsFocus } from "@/Views/Hooks/Song/useEffectsFocus";
import { useMixReference } from "@/Views/Hooks/Song/useMixReference";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import {
  MIX_DRAWER_AUTOMIX_CHOICES,
  MIX_DRAWER_CONTROL_LABELS,
  MIX_DRAWER_LEVEL_STEP,
  MIX_DRAWER_LOUDNESS_TARGETS,
  MIX_DRAWER_MASTER_RANGE,
  MIX_DRAWER_MASTER_TICKS,
} from "@/Views/Models/Song/Config/MixDrawerConfig";
import { MacroLabel } from "@/Views/Models/Song/Models/MacroLabel";
import { MixDrawerCommands } from "@/Views/Models/Song/Models/MixDrawerCommands";
import { MixDrawerModel } from "@/Views/Models/Song/Models/MixDrawerModel";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import type { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import type { MixControlView } from "@/Views/Models/Song/Types/MixControlView";
import type { MixPreviewChange } from "@/Views/Models/Song/Types/MixPreviewChange";
import type { MixStripView } from "@/Views/Models/Song/Types/MixStripView";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { LevelMeter } from "./LevelMeter";
import { MixAutoSection } from "./MixAutoSection";
import { MixBusEffects } from "./MixBusEffects";
import { MixCharacterSection } from "./MixCharacterSection";
import { MixMasterPopover } from "./MixMasterPopover";
import { MixReverbPopover } from "./MixReverbPopover";
import { MixStripCard } from "./MixStripCard";

export interface MixDrawerProps
{
  readonly score: string;
  readonly track: string | null;
  readonly tracks: readonly string[];
  readonly telemetry: PlaybackTelemetryStore;
  readonly projectFiles: ProjectFileService;
  readonly plan: RenderPlan | null;
  readonly automix: AutoMixReport | null;
  readonly analysis?: Pick<AnalysisPort, "pickReference" | "measureReference">;
  readonly onSelectTrack?: (track: string) => void;
  readonly onPreview?: (track: string, change: MixPreviewChange | null) => void;
  readonly effectsFocus: SongEffectsFocus;
}

export function MixDrawer({ score, track, tracks, telemetry, projectFiles, plan, automix, analysis, onSelectTrack, onPreview, effectsFocus }: MixDrawerProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const content = useContext(ContentContext)?.catalog ?? ContentCatalog.EMPTY;
  const bindings = useMemo(() => SongScoreCache.expand(score).macros, [score]);

  const strips = useMemo(() => new Map<string, MixStripView>(tracks.map((candidate) => [candidate, MixDrawerModel.build(parsed, bindings, plan, candidate, automix)])), [
    automix,
    bindings,
    parsed,
    plan,
    tracks,
  ]);

  const master = useMemo(() => MixDrawerModel.master(parsed, plan), [parsed, plan]);
  const macroByName = useMemo(() => new Map(parsed.macros.map((macro) => [`${macro.track}.${macro.name}`, macro])), [parsed]);
  const selected = track === null ? null : (strips.get(track) ?? null);
  const [note, setNote] = useState<string | null>(null);
  const effectsOpen = useEffectsFocus(effectsFocus);

  useEffect(() => {
    setNote(null);
  }, [track]);

  const apply = useCallback((commands: readonly ScoreCommand[]): void => {
    const outcome = projectFiles.applyScoreTransaction(commands, { source: "user" });

    setNote(outcome.ok ? null : outcome.error);
  }, [projectFiles]);

  const reference = useMixReference({
    analysis,
    projectFiles,
    reference: parsed.references.find((candidate) => candidate.name === parsed.master["reference"]) ?? null,
    apply,
    onError: (message) => setNote(t("bootstrap.mixMasterReferenceFailed", { message })),
  });

  const commitControl = useCallback((stripTrack: string, control: MixControlView, value01: number): void => {
    if (control.kind === "mix") {
      apply(MixDrawerCommands.setMixParam(stripTrack, control.name, value01));

      return;
    }

    const macro: MacroDef | undefined = macroByName.get(`${stripTrack}.${control.name}`);

    if (macro !== undefined) {
      apply(MixDrawerCommands.setMacroValue(macro, value01));
    }
  }, [apply, macroByName]);

  const openEffects = useCallback((target: string): void => {
    effectsFocus.show(target, 0);
  }, [effectsFocus]);

  const labelFor = (control: MixControlView): string => {
    if (control.kind === "macro") {
      return MacroLabel.of(control.name);
    }

    return t(MIX_DRAWER_CONTROL_LABELS[control.name]);
  };

  return (
    <div className="relative flex h-full min-h-0 p-3" data-testid="mix-drawer">
      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto" data-testid="mix-strips">
        {tracks.length === 0 && <p className="flex-1 text-xs text-muted-foreground">{t("bootstrap.mixSelectTrack")}</p>}
        {tracks.map((candidate) => {
          const strip = strips.get(candidate);

          if (strip === undefined) {
            return null;
          }

          return (
            <MixStripCard
              key={candidate}
              labelFor={labelFor}
              meterSlot={tracks.indexOf(candidate)}
              selected={candidate === track}
              identity={TrackInstrument.inScore(parsed, candidate, content)}
              strip={strip}
              telemetry={telemetry}
              track={candidate}
              onApply={apply}
              onCommitControl={commitControl}
              onOpenEffects={openEffects}
              {...(onSelectTrack === undefined ? {} : { onSelectTrack })}
              {...(onPreview === undefined ? {} : { onPreview })}
            />
          );
        })}
        <div className="sticky right-0 z-20 ml-auto flex w-72 shrink-0 flex-col gap-3 rounded-lg border bg-background p-3 shadow-[-12px_0_12px_-12px_rgb(0_0_0/0.35)]" data-testid="mix-master">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">{t("bootstrap.mixMaster")}</span>
            <div aria-label={t("bootstrap.mixMasterMeter")} className="flex flex-col gap-1" data-testid="mix-master-meter" role="img">
              {(["masterLeft", "masterRight"] as const).map((slot) => <LevelMeter key={slot} axis="horizontal" className="h-1.5 w-full" slot={slot} telemetry={telemetry} />)}
            </div>
          </div>
          <ValueSlider
            ariaLabel={t("bootstrap.mixLoudness")}
            disabled={locked}
            format={(value) => t("bootstrap.boardLevelValue", { value: value.toFixed(1) })}
            label={t("bootstrap.mixLoudness")}
            max={MIX_DRAWER_MASTER_RANGE[1]}
            min={MIX_DRAWER_MASTER_RANGE[0]}
            step={MIX_DRAWER_LEVEL_STEP}
            ticks={SliderTicks.decibels(MIX_DRAWER_MASTER_TICKS)}
            value={master.loudnessDb}
            onCommit={(value) => apply(MixDrawerCommands.setMasterLoudness(value))}
          />
          <Select disabled={locked} value={master.target ?? ""} onValueChange={(target) => apply(MixDrawerCommands.setMasterTarget(target))}>
            <SelectTrigger aria-label={t("bootstrap.mixLoudnessTarget")} className="w-full" data-testid="mix-master-target" size="sm">
              <SelectValue placeholder={t("bootstrap.mixLoudnessUnset")} />
            </SelectTrigger>
            <SelectContent>
              {MIX_DRAWER_LOUDNESS_TARGETS.map((target) => (
                <SelectItem key={target} value={target}>
                  {t(`bootstrap.mixLoudnessTargets.${target}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select disabled={locked} value={master.automix} onValueChange={(choice) => apply(MixDrawerCommands.setMasterAutomix(choice))}>
            <SelectTrigger aria-label={t("bootstrap.mixAutomix")} className="w-full" data-testid="mix-master-automix" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MIX_DRAWER_AUTOMIX_CHOICES.map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {t(`bootstrap.mixAutomixChoices.${choice}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <MixBusEffects open={effectsOpen?.target ?? null} score={parsed} onOpen={openEffects} />
          <div className="mt-auto flex gap-1.5">
            {automix !== null && <MixMasterPopover master={automix.master} reference={reference} onApply={apply} />}
            <MixReverbPopover
              room={master.reverbRoom}
              roomBusRoom={master.roomBusRoom}
              roomBusSpace={master.roomBusSpace}
              roomBusUsed={master.roomBusUsed}
              space={master.reverbSpace}
              onRoom={(room) => apply(MixDrawerCommands.setMasterRoom(room))}
              onRoomBusRoom={(room) => apply(MixDrawerCommands.setMasterRoomBusRoom(room))}
              onRoomBusSpace={(space) => apply(MixDrawerCommands.setMasterRoomBusSpace(space))}
              onSpace={(space) => apply(MixDrawerCommands.setMasterReverb(space))}
            />
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  className="min-w-0 flex-1 justify-start gap-1.5 px-2"
                  data-testid="mix-advanced-trigger"
                  disabled={selected === null}
                  size="sm"
                  title={selected?.track}
                  variant="outline"
                >
                  <Cable aria-hidden="true" />
                  <span className="truncate">{t("bootstrap.mixAdvanced")}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80" side="top">
                <div className="flex flex-col gap-3 text-xs">
                  {selected !== null && (
                    <MixAutoSection
                      decision={selected.auto}
                      track={selected.track}
                      onAuto={(on) => apply(MixDrawerCommands.setTrackAuto(selected.track, on))}
                      onDecision={(kind, on) => apply(MixDrawerCommands.setTrackAutoDecision(selected.track, kind, on))}
                    />
                  )}
                  {selected !== null && (
                    <MixCharacterSection
                      character={selected.character}
                      stutter={selected.stutter}
                      onChange={(param, value) => apply(MixDrawerCommands.setMixParam(selected.track, param, value))}
                      onStutter={(param, value) => apply(MixDrawerCommands.setStutter(selected.track, param, value))}
                    />
                  )}
                  <section className="flex flex-col gap-1" data-testid="mix-sends">
                    <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("bootstrap.mixSends")}</span>
                    {(selected?.sends ?? []).map((send) => (
                      <span key={send.bus} className="font-mono" data-testid={`mix-send-${send.bus}`}>
                        {t("bootstrap.mixSendGain", { bus: send.bus, db: send.gainDb.toFixed(1) })}
                      </span>
                    ))}
                    {(selected?.sends ?? []).length === 0 && <span className="text-muted-foreground">{t("bootstrap.mixNoSends")}</span>}
                  </section>
                  <section className="flex flex-col gap-1" data-testid="mix-inserts">
                    <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("bootstrap.mixInserts")}</span>
                    {(selected?.inserts ?? []).map((insert, index) => (
                      <span key={`${insert.kind}:${index}`} className="font-mono" data-testid={`mix-insert-${insert.kind}`}>
                        {insert.kind}
                      </span>
                    ))}
                    {(selected?.inserts ?? []).length === 0 && <span className="text-muted-foreground">{t("bootstrap.mixNoInserts")}</span>}
                  </section>
                  <section className="flex flex-col gap-1" data-testid="mix-automation">
                    <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("bootstrap.mixAutomation")}</span>
                    {(selected?.automation ?? []).map((lane) => (
                      <span key={`${lane.target}@${lane.section}`} className="font-mono" data-testid={`mix-automation-${lane.target}-${lane.section}`}>
                        {t("bootstrap.mixAutomationLane", { target: lane.target, section: lane.section, points: lane.points })}
                      </span>
                    ))}
                    {(selected?.automation ?? []).length === 0 && <span className="text-muted-foreground">{t("bootstrap.mixNoAutomation")}</span>}
                  </section>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>
      {note !== null && (
        <p className="absolute right-3 bottom-1 text-[11px] text-warning" data-testid="mix-drawer-note">
          {note}
        </p>
      )}
    </div>
  );
}
