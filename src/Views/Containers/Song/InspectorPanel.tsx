import { Clock, Gauge, KeyRound, Layers, ListMusic, MessageSquare, Music2, Ruler, SlidersHorizontal, Sparkles, Volume2, Wand2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { InstrumentChip } from "@/Views/Components/Instruments/InstrumentChip";
import { TrackBadge } from "@/Views/Components/Instruments/TrackBadge";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { useInstrumentLabels } from "@/Views/Hooks/Instruments/useInstrumentLabels";
import { cn } from "@/Views/Lib/Cn/cn";
import { InstrumentTally } from "@/Views/Models/Instruments/Models/InstrumentTally";
import { INSPECTOR_QUICK_ASKS } from "@/Views/Models/Song/Config/InspectorConfig";
import { InspectorFacts } from "@/Views/Models/Song/Models/InspectorFacts";
import { InspectorModel } from "@/Views/Models/Song/Models/InspectorModel";
import { MacroLabel } from "@/Views/Models/Song/Models/MacroLabel";
import { MixDrawerCommands } from "@/Views/Models/Song/Models/MixDrawerCommands";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import type { TrackMacroView } from "@/Views/Models/Song/Types/TrackMacroView";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { DrawerCard } from "./DrawerCard";
import { SoundControlCard } from "./SoundControlCard";

export interface InspectorPanelProps
{
  readonly score: string;
  readonly selection: SongSelection;
  readonly projectFiles: ProjectFileService;
  readonly onQuickAsk?: (message: string) => void;
}

export function InspectorPanel({ score, selection, projectFiles, onQuickAsk }: InspectorPanelProps)
{
  const { t } = useTranslation("home");
  const content = useContext(ContentContext)?.catalog ?? ContentCatalog.EMPTY;
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const bindings = useMemo(() => SongScoreCache.expand(score).macros, [score]);
  const view = useMemo(() => InspectorModel.build(parsed, bindings, selection), [bindings, parsed, selection]);
  const song = useMemo(() => InspectorFacts.song(parsed), [parsed]);
  const lineup = useMemo(() => InstrumentTally.of(parsed.tracks, content), [content, parsed]);
  const labels = useInstrumentLabels();
  const macroByName = useMemo(() => new Map(parsed.macros.map((macro) => [`${macro.track}.${macro.name}`, macro])), [parsed]);
  const [note, setNote] = useState<string | null>(null);
  const { agent: agentWorking } = useEditLock();

  useEffect(() => {
    setNote(null);
  }, [selection]);

  const apply = useCallback((commands: readonly ScoreCommand[]): void => {
    const outcome = projectFiles.applyScoreTransaction(commands, { source: "user" });

    setNote(outcome.ok ? null : outcome.error);
  }, [projectFiles]);

  const commitMacro = useCallback((macro: TrackMacroView, value01: number): void => {
    const declared: MacroDef | undefined = macroByName.get(`${selection.track ?? ""}.${macro.name}`);

    if (declared !== undefined) {
      apply(MixDrawerCommands.setMacroValue(declared, value01));
    }
  }, [apply, macroByName, selection.track]);

  const fact = (Icon: LucideIcon, label: string, value: ReactNode, testId?: string): ReactNode => (
    <div className="grid grid-cols-[1rem_6rem_minmax(0,1fr)] items-start gap-x-2 text-sm" data-testid={testId}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 text-muted-foreground" />
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0">{value}</div>
    </div>
  );

  const tile = (Icon: LucideIcon, value: string, label: string): ReactNode => (
    <div key={label} className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2">
      <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-semibold tabular-nums">{value}</span>
        <span className="truncate text-xs text-muted-foreground">{label}</span>
      </span>
    </div>
  );

  const minutes = `${Math.floor(song.seconds / 60)}:${String(song.seconds % 60).padStart(2, "0")}`;

  const songOverview = (
    <div className="flex flex-col gap-3" data-testid="inspector-song">
      <div className="grid grid-cols-2 gap-2">
        {tile(Gauge, t("bootstrap.inspectorTempo", { bpm: song.tempo }), t("bootstrap.inspectorTempoLabel"))}
        {tile(KeyRound, song.key, t("bootstrap.inspectorKeyLabel"))}
        {tile(Music2, song.meter, t("bootstrap.inspectorMeterLabel"))}
        {tile(Clock, minutes, t("bootstrap.inspectorLength", { bars: song.bars }))}
        {tile(ListMusic, String(song.parts), t("bootstrap.inspectorParts"))}
        {tile(Layers, String(song.tracks), t("bootstrap.inspectorTracks"))}
      </div>
      <div className="flex flex-wrap gap-1.5" data-testid="inspector-instruments">
        {lineup.map((entry) => <InstrumentChip key={entry.instrument} count={entry.count} instrument={entry.instrument} role={entry.role} />)}
      </div>
      <p className="text-xs text-muted-foreground">{t("bootstrap.inspectorEmpty")}</p>
    </div>
  );

  const trackView = (): ReactNode => {
    if (view.track === null) {
      return null;
    }

    const track = view.track;
    const facts = InspectorFacts.track(parsed, track.name);
    const identity = TrackInstrument.inScore(parsed, track.name, content);
    const described = SoundSwapModel.describe(parsed, track.name, content);
    const soundName = track.sound === "" ? t("bootstrap.boardNoSound") : (described?.name ?? track.sound);
    let playsIn: ReactNode = <span className="text-muted-foreground">{t("bootstrap.inspectorPlaysNowhere")}</span>;
    let effects: ReactNode = <span className="text-muted-foreground">{t("bootstrap.inspectorNoEffects")}</span>;
    const mix = [facts.level === null ? null : t("bootstrap.inspectorLevel", { db: facts.level }), facts.pan === null ? null : t("bootstrap.inspectorPan", { pan: facts.pan })];

    if (facts.sections.length > 0) {
      playsIn = <span className="flex flex-wrap gap-1">{facts.sections.map((section) => <Badge key={section} className="font-normal" variant="secondary">{section}</Badge>)}</span>;
    }

    if (facts.effects.length > 0) {
      effects = (
        <span className="flex flex-wrap gap-1">
          {facts.effects.map((effect, index) => (
            <Badge key={`${effect.kind}-${index}`} className={cn("font-normal", effect.bypass && "line-through opacity-60")} variant="outline">
              {t(`bootstrap.fx.kind.${effect.kind}`, { defaultValue: effect.kind })}
            </Badge>
          ))}
        </span>
      );
    }

    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          {identity !== null && <TrackBadge className="size-11" instrument={identity.instrument} role={identity.role} size="lg" testId="inspector-track-instrument" />}
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-base font-semibold" data-testid="inspector-track">{track.name}</span>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span aria-hidden="true" className={cn("size-2 rounded-full", SongRolePalette.tone(track.role).solid)} />
              {labels.role(track.role)}
              {identity !== null && <span>· {labels.instrument(identity.instrument)}</span>}
              {track.layer && track.parent !== null && <Badge variant="outline">{t("bootstrap.inspectorLayer", { parent: track.parent })}</Badge>}
            </span>
          </span>
        </div>
        <div className="flex flex-col gap-2">
          {fact(
            Sparkles,
            t("bootstrap.inspectorSound"),
            <span className="flex min-w-0 flex-col" title={track.sound}>
              <span className="truncate font-medium">{soundName}</span>
              {track.sound !== "" && <span className="truncate font-mono text-[11px] text-muted-foreground">{track.sound}</span>}
            </span>,
            "inspector-sound",
          )}
          {fact(ListMusic, t("bootstrap.inspectorPlaysIn"), playsIn, "inspector-plays-in")}
          {fact(Wand2, t("bootstrap.inspectorEffects"), effects, "inspector-effects")}
          {(facts.level !== null || facts.pan !== null) && fact(Volume2, t("bootstrap.inspectorMix"), <span className="tabular-nums">{mix.filter((part) => part !== null).join(" · ")}</span>)}
        </div>
      </div>
    );
  };

  const partView = view.part !== null && (
    <div className="flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-2">
        <Ruler aria-hidden="true" className="size-4 text-muted-foreground" />
        <Badge className="text-xs" data-testid="inspector-part" variant="secondary">
          {view.part.label}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="inspector-part-detail">
        {view.part.bars !== null && <span className="rounded-md border bg-card px-2 py-0.5">{t("bootstrap.inspectorPartBars", { bars: view.part.bars })}</span>}
        {view.part.keyOverride !== null && <span className="rounded-md border bg-card px-2 py-0.5">{t("bootstrap.inspectorPartKey", { key: view.part.keyOverride })}</span>}
        {view.part.tempoOverride !== null && <span className="rounded-md border bg-card px-2 py-0.5">{t("bootstrap.inspectorPartTempo", { bpm: view.part.tempoOverride })}</span>}
      </div>
    </div>
  );

  const empty = view.track === null && view.part === null;

  return (
    <div className="grid h-full min-h-0 gap-3 p-3 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)_minmax(0,20rem)]" data-testid="inspector-panel">
      <DrawerCard className="overflow-y-auto" icon={empty ? Music2 : Layers} title={empty ? t("bootstrap.inspectorSong") : t("bootstrap.inspectorSelection")}>
        {empty && songOverview}
        {trackView()}
        {partView}
      </DrawerCard>
      <DrawerCard className="overflow-y-auto" icon={SlidersHorizontal} testId="inspector-macros" title={t("bootstrap.inspectorMacros")}>
        {view.track === null && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center text-sm text-muted-foreground">
            <SlidersHorizontal aria-hidden="true" className="size-6 opacity-50" />
            {t("bootstrap.inspectorMacrosEmpty")}
          </div>
        )}
        {view.track !== null && view.macros.length === 0 && <span className="text-sm text-muted-foreground">{t("bootstrap.inspectorNoMacros")}</span>}
        {view.track !== null && view.macros.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(19rem,100%),1fr))] gap-2">
            {view.macros.map((macro) => (
              <div key={macro.key} className="flex min-w-0 flex-col gap-0.5">
                <SoundControlCard
                  ariaLabel={`${selection.track ?? ""}.${macro.name}`}
                  display={macro.display}
                  format={macro.format}
                  inactive={!macro.active}
                  label={MacroLabel.of(macro.name)}
                  target={macro.target}
                  testId={`inspector-macro-${macro.name}`}
                  value01={macro.value01}
                  onCommit={(value01) => commitMacro(macro, value01)}
                />
                <span className="truncate px-3 font-mono text-[10px] text-muted-foreground/80" data-testid={`inspector-binding-${macro.name}`}>
                  {t("bootstrap.inspectorBinding", { target: macro.target, range: macro.range ?? "—" })}
                </span>
              </div>
            ))}
          </div>
        )}
        {note !== null && (
          <p className="text-xs text-warning" data-testid="inspector-note">
            {note}
          </p>
        )}
      </DrawerCard>
      <DrawerCard className="overflow-y-auto" hint={t("bootstrap.inspectorAskHint")} icon={MessageSquare} title={t("bootstrap.inspectorAskTitle")}>
        <div className="flex flex-col gap-1.5" data-testid="inspector-quick-asks">
          {INSPECTOR_QUICK_ASKS.map((ask) => {
            const Icon = ask.icon;
            const message = t(ask.messageKey);

            return (
              <Button
                key={ask.id}
                className="h-auto justify-start gap-2.5 px-2.5 py-1.5 text-left"
                disabled={onQuickAsk === undefined || agentWorking}
                variant="outline"
                onClick={() => onQuickAsk?.(message)}
              >
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Icon className="size-4" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{t(ask.labelKey)}</span>
                  <span className="truncate text-xs font-normal text-muted-foreground">{message}</span>
                </span>
              </Button>
            );
          })}
        </div>
      </DrawerCard>
    </div>
  );
}
