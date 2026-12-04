import { Snowflake, Sparkles, TriangleAlert } from "lucide-react";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PlayableRangeResolver } from "@/Application/Audio/Models/PlayableRangeResolver";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/Views/Components/Ui/tabs";
import { cn } from "@/Views/Lib/Cn/cn";
import { CLIP_DRAWER_INHERITED_ARTICULATION } from "@/Views/Models/Song/Config/ClipDrawerConfig";
import { ClipArticulations } from "@/Views/Models/Song/Models/ClipArticulations";
import { ClipDrumGridModel } from "@/Views/Models/Song/Models/ClipDrumGridModel";
import { ClipKitLanes } from "@/Views/Models/Song/Models/ClipKitLanes";
import { ClipNoteEdits } from "@/Views/Models/Song/Models/ClipNoteEdits";
import { ClipPianoRollModel } from "@/Views/Models/Song/Models/ClipPianoRollModel";
import { ClipStyleModel } from "@/Views/Models/Song/Models/ClipStyleModel";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import type { ClipNote } from "@/Views/Models/Song/Types/ClipNote";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import { ContentContext } from "@/Views/Providers/Content/content-context";

import { AudioClipPanel } from "./AudioClipPanel";
import { ClipDrumGrid } from "./ClipDrumGrid";
import { ClipPianoRoll } from "./ClipPianoRoll";
import { ClipPlayPanel } from "./ClipPlayPanel";
import { ClipTextEditor } from "./ClipTextEditor";
import { DrawerEmptyState } from "./DrawerEmptyState";

export interface ClipDrawerProps
{
  readonly score: string;
  readonly selection: ClipSelection;
  readonly projectFiles: ProjectFileService;
  readonly onClose: () => void;
  readonly embedded?: boolean;
  readonly onPreviewNote?: (track: string, pitch: number, velocity: number) => void;
}

function addressOf(selection: ClipSelection): string
{
  return `${selection.track}@${selection.section}${selection.occurrence === null ? "" : `#${selection.occurrence}`}${selection.variant === null ? "" : `/${selection.variant}`}`;
}

export function ClipDrawer({ score, selection, projectFiles, onClose, embedded = false, onPreviewNote }: ClipDrawerProps)
{
  const { t } = useTranslation("home");
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const performed = useMemo(() => SongScoreCache.expand(score), [score]);
  const content = useContext(ContentContext);

  const playable = useMemo(
    () =>
      PlayableRangeResolver.of(
        { score: parsed, content: content?.catalog ?? null, sounds: projectFiles.assets.soundTexts(), pluginSounds: projectFiles.current()?.pluginSounds ?? [] },
        selection.track,
      ),
    [content?.catalog, parsed, projectFiles, selection.track],
  );

  const pianoRoll = useMemo(() => ClipPianoRollModel.build(parsed, performed, selection, playable), [parsed, performed, playable, selection]);
  const kitLanes = useMemo(() => ClipKitLanes.of(parsed, selection.track, content?.catalog ?? null), [parsed, selection.track, content?.catalog]);
  const kitPitches = useMemo(() => ClipKitLanes.pitches(parsed, selection.track, content?.catalog ?? null), [parsed, selection.track, content?.catalog]);
  const drumGrid = useMemo(() => ClipDrumGridModel.build(parsed, selection, kitLanes), [parsed, selection, kitLanes]);
  const articulations = useMemo(() => ClipArticulations.of(parsed, selection.track, content?.catalog ?? null), [parsed, selection.track, content?.catalog]);
  const style = useMemo(() => ClipStyleModel.of(parsed, selection), [parsed, selection]);
  const [notice, setNotice] = useState<{ readonly text: string; readonly requiresFrozen: boolean } | null>(null);

  const [view, setView] = useState(drumGrid.kind === "drums" ? "drums" : "roll");
  const shownSelection = useRef(selection);

  useEffect(() => {
    setNotice(null);
  }, [selection]);

  useEffect(() => {
    if (shownSelection.current === selection) {
      return;
    }

    shownSelection.current = selection;
    setView(drumGrid.kind === "drums" ? "drums" : "roll");
  }, [drumGrid.kind, selection]);

  const apply = useCallback((commands: readonly ScoreCommand[], success: { readonly text: string; readonly requiresFrozen: boolean } | null): boolean => {
    const outcome = projectFiles.applyScoreTransaction(commands, { source: "user" });

    setNotice(outcome.ok ? success : { text: outcome.error, requiresFrozen: false });

    return outcome.ok;
  }, [projectFiles]);

  const editNotes = useCallback((notes: readonly ClipNote[]): void => {
    const froze = pianoRoll.generator;
    const success = froze ? { text: t("bootstrap.clipDrawerFrozenNotice"), requiresFrozen: true } : null;

    apply([{ kind: "editClipNotes", address: selection, notes: ClipNoteEdits.toScoreNotes(notes) }], success);
  }, [apply, pianoRoll.generator, selection, t]);

  const editPattern = useCallback((pattern: string): void => {
    apply([{ kind: "setClip", address: selection, patch: { kind: drumGrid.kind ?? "drums", pattern } }], null);
  }, [apply, drumGrid.kind, selection]);

  const editArticulation = useCallback((value: string): void => {
    const patch = value === CLIP_DRAWER_INHERITED_ARTICULATION ? { removeParams: ["articulation"] } : { params: { articulation: value } };

    apply([{ kind: "setClip", address: selection, patch }], null);
  }, [apply, selection]);

  const editStyle = useCallback((params: Readonly<Record<string, string | number>>, remove: readonly string[], pattern?: string): void => {
    apply([{ kind: "setClip", address: selection, patch: { params, removeParams: remove, ...(pattern === undefined ? {} : { pattern }) } }], null);
  }, [apply, selection]);

  const audioTrack = parsed.tracks.some((track) => track.name === selection.track && track.take !== null);

  const drums = drumGrid.kind === "drums";
  const scratch = pianoRoll.kind === "scratch";
  const unscratched = view === "drums" && !drums ? "roll" : view;
  const shownView = scratch ? "text" : unscratched;
  const showPanel = !scratch && (style !== null || (articulations !== null && pianoRoll.hasClip));
  const visibleNotice = notice !== null && (!notice.requiresFrozen || pianoRoll.frozen) ? notice : null;

  const previewNote = onPreviewNote === undefined ? undefined : (pitch: number | null, velocity: number): void => {
    if (pitch !== null) {
      onPreviewNote(selection.track, playable === null ? pitch : PlayableRangeResolver.fold(pitch, playable), velocity);
    }
  };

  return (
    <div className={cn("flex h-full min-h-0 flex-col gap-2 px-3 pt-2 pb-3", !embedded && "rounded-md border border-border/60")} data-testid="clip-drawer">
      {!embedded && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium">{t("bootstrap.clipEditorTitle")}</span>
          <span className="font-mono text-[10px] text-muted-foreground">{addressOf(selection)}</span>
          {pianoRoll.frozen && (
            <Badge className="h-4 px-1 text-[9px]" variant="outline">
              {t("bootstrap.boardKind.frozen")}
            </Badge>
          )}
          <div className="ml-auto">
            <Button size="sm" variant="ghost" onClick={onClose}>
              {t("bootstrap.clipEditorClose")}
            </Button>
          </div>
        </div>
      )}
      {audioTrack && <AudioClipPanel score={score} selection={selection} />}
      {!audioTrack && (
        <Tabs className="min-h-0 flex-1 gap-2" value={shownView} onValueChange={setView}>
          {(drums || scratch) && (
            <div className="flex min-h-8 flex-wrap items-center gap-2" data-testid="clip-toolbar">
              {drums && (
                <TabsList className="h-8">
                  <TabsTrigger className="px-3 text-xs" value="drums">{t("bootstrap.clipDrawerDrumGrid")}</TabsTrigger>
                  <TabsTrigger className="px-3 text-xs" value="roll">{t("bootstrap.clipDrawerPianoRoll")}</TabsTrigger>
                </TabsList>
              )}
              {scratch && <span className="text-sm font-medium">{t("bootstrap.clipDrawerScratch")}</span>}
            </div>
          )}
          <div className="flex min-h-0 flex-1 gap-3">
            <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
              {visibleNotice !== null && (
                <p
                  className="pointer-events-none absolute bottom-16 left-20 z-40 max-w-[70%] truncate rounded-md border bg-card/95 px-2 py-1 text-xs text-warning shadow-sm"
                  data-testid="clip-drawer-notice"
                  title={visibleNotice.text}
                >
                  {visibleNotice.text}
                </p>
              )}
              <TabsContent className="flex min-h-0 flex-col" value="roll">
                {pianoRoll.error !== null && <DrawerEmptyState description={pianoRoll.error} icon={TriangleAlert} testId="clip-drawer-error" title={t("bootstrap.clipDrawerUnreachable")} />}
                {pianoRoll.error === null && (
                  <ClipPianoRoll
                    articulations={articulations}
                    model={pianoRoll}
                    onNotes={editNotes}
                    {...(previewNote === undefined ? {} : { onPreviewNote: previewNote })}
                  />
                )}
              </TabsContent>
              {drums && (
                <TabsContent className="flex min-h-0 flex-col" value="drums">
                  <ClipDrumGrid
                    grid={drumGrid}
                    onPattern={editPattern}
                    {...(previewNote === undefined ? {} : { onPreviewHit: (lane: string, velocity: number) => previewNote(kitPitches.get(lane) ?? null, velocity) })}
                  />
                </TabsContent>
              )}
              {scratch && (
                <TabsContent className="flex min-h-0 flex-col" value="text">
                  <ClipTextEditor embedded onClose={onClose} projectFiles={projectFiles} score={score} selection={selection} />
                </TabsContent>
              )}
            </div>
            {showPanel && (
              <aside className="flex w-[min(42rem,36%)] min-w-[21rem] shrink-0 flex-col gap-3 overflow-y-auto rounded-lg border bg-background p-3" data-testid="clip-play-panel">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Sparkles aria-hidden="true" className="size-4 text-muted-foreground" />
                  {t("bootstrap.clipPlayTitle")}
                  {embedded && pianoRoll.frozen && (
                    <Badge className="ml-auto gap-1 font-normal" variant="outline">
                      <Snowflake aria-hidden="true" className="text-info" />
                      {t("bootstrap.boardKind.frozen")}
                    </Badge>
                  )}
                </h3>
                <ClipPlayPanel
                  articulation={pianoRoll.clipArticulation}
                  articulations={pianoRoll.hasClip ? articulations : null}
                  view={style}
                  onArticulation={editArticulation}
                  onChange={editStyle}
                />
              </aside>
            )}
          </div>
        </Tabs>
      )}
    </div>
  );
}
