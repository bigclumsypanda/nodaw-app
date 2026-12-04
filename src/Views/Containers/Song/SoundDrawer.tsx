import { AudioWaveform, FileCode, Gauge, Music2, SlidersHorizontal, Speaker, Wand2 } from "lucide-react";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { DxRecipeParser } from "@/Application/Audio/Models/DxRecipeParser";
import { DxRecipePrinter } from "@/Application/Audio/Models/DxRecipePrinter";
import { SoundRecipeCompiler } from "@/Application/Audio/Models/SoundRecipeCompiler";
import type { DxParams } from "@/Application/Audio/Types/DxParams";
import { USER_PACK_PREFIX } from "@/Application/Content/Config/UserLibraryConfig";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import type { SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { Button } from "@/Views/Components/Ui/button";
import { Textarea } from "@/Views/Components/Ui/textarea";
import { useSoundBankImport } from "@/Views/Hooks/Song/useSoundBankImport";
import { useSoundTrial } from "@/Views/Hooks/Song/useSoundTrial";
import { SOUND_CHAIN_GEAR_GROUPS, SOUND_CHAIN_GROUPS } from "@/Views/Models/Song/Config/SoundChainGroupsConfig";
import type { PluginTrackActions } from "@/Views/Models/Song/Interfaces/PluginTrackActions";
import type { SoundAudition } from "@/Views/Models/Song/Interfaces/SoundAudition";
import { MacroLabel } from "@/Views/Models/Song/Models/MacroLabel";
import { MixDrawerCommands } from "@/Views/Models/Song/Models/MixDrawerCommands";
import { ScratchRecordsModel } from "@/Views/Models/Song/Models/ScratchRecordsModel";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import { SoundDrawerCommands } from "@/Views/Models/Song/Models/SoundDrawerCommands";
import { SoundDrawerModel } from "@/Views/Models/Song/Models/SoundDrawerModel";
import { SoundFmModel } from "@/Views/Models/Song/Models/SoundFmModel";
import { TrackChainModel } from "@/Views/Models/Song/Models/TrackChainModel";
import type { TrackMacroView } from "@/Views/Models/Song/Types/TrackMacroView";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

import { DrawerCard } from "./DrawerCard";
import { DrawerEmptyState } from "./DrawerEmptyState";
import { DrawerGroup } from "./DrawerGroup";
import { PluginTrackSection } from "./PluginTrackSection";
import { ScratchRecordsRow } from "./ScratchRecordsRow";
import { SoundBrowser } from "./SoundBrowser";
import { SoundChainRow } from "./SoundChainRow";
import { SoundControlCard } from "./SoundControlCard";
import { SoundFmSection } from "./SoundFmSection";
import { SoundGearRow } from "./SoundGearRow";
import { SoundPluginControls } from "./SoundPluginControls";
import { UserLibraryTrackSection } from "./UserLibraryTrackSection";

export interface SoundDrawerProps
{
  readonly score: string;
  readonly track: string | null;
  readonly projectFiles: ProjectFileService;
  readonly soundBanks?: SoundBankPort;
  readonly pluginTracks?: PluginTrackActions;
  readonly audition?: SoundAudition;
}

export function SoundDrawer({ score, track, projectFiles, soundBanks, pluginTracks, audition }: SoundDrawerProps)
{
  const { t } = useTranslation("home");
  const content = useContext(ContentContext)?.catalog ?? ContentCatalog.EMPTY;
  const plugins = usePlugins();
  const { locked } = useEditLock();
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const bindings = useMemo(() => SongScoreCache.expand(score).macros, [score]);
  const [assets, setAssets] = useState<ReadonlyMap<string, string>>(() => projectFiles.assets.soundTexts());
  const view = useMemo(() => SoundDrawerModel.build(parsed, bindings, assets, track), [assets, bindings, parsed, track]);
  const chain = useMemo(() => (track === null ? null : TrackChainModel.of(parsed, track, content, projectFiles.assets.registeredSamples())), [content, parsed, projectFiles, track]);
  const macroByName = useMemo(() => new Map(parsed.macros.map((macro) => [`${macro.track}.${macro.name}`, macro])), [parsed]);
  const scratchRecords = useMemo(() => (track === null ? [] : ScratchRecordsModel.of(parsed, track)), [parsed, track]);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const fm = useMemo(() => SoundFmModel.build(view), [view]);
  const refreshAssets = useCallback((): void => setAssets(new Map(projectFiles.assets.soundTexts())), [projectFiles]);
  const importBank = useSoundBankImport({ soundBanks, projectFiles, onNote: setNote, onImported: refreshAssets });
  const projectVoices = useMemo(() => [...assets].filter(([, text]) => DxRecipeParser.isRecipe(text)).map(([name]) => `sfx/${name}`), [assets]);

  useEffect(() => {
    setDraft(view.editor.kind === "none" ? "" : view.editor.text);
  }, [view.editor]);

  useEffect(() => {
    setNote(null);
  }, [track]);

  const apply = useCallback((commands: readonly ScoreCommand[]): void => {
    const outcome = projectFiles.applyScoreTransaction(commands, { source: "user" });

    setNote(outcome.ok ? null : outcome.error);
  }, [projectFiles]);

  const trial = useSoundTrial({ audition, score: parsed, track: track ?? "", apply });

  const validation = useMemo((): { readonly valid: boolean; readonly message: string | null } => {
    if (view.editor.kind === "none") {
      return { valid: false, message: null };
    }

    if (draft === view.editor.text) {
      return { valid: false, message: t("bootstrap.soundsUnchanged") };
    }

    const result = SoundRecipeCompiler.compile(draft);

    return result.ok ? { valid: true, message: null } : { valid: false, message: t("bootstrap.soundsInvalid", { message: result.error }) };
  }, [draft, t, view.editor]);

  const commitMacro = useCallback((macro: TrackMacroView, value01: number): void => {
    const declared: MacroDef | undefined = macroByName.get(`${track ?? ""}.${macro.name}`);

    if (declared !== undefined) {
      apply(MixDrawerCommands.setMacroValue(declared, value01));
    }
  }, [apply, macroByName, track]);

  const saveEditor = (): void => {
    if (track === null || view.editor.kind === "none" || view.editor.kind === "declare" || !validation.valid) {
      return;
    }

    if (view.editor.kind === "project") {
      try {
        projectFiles.assets.setSound(view.editor.name, draft);
      } catch (error) {
        setNote(error instanceof Error ? error.message : String(error));

        return;
      }

      setAssets(new Map(projectFiles.assets.soundTexts()));

      if (projectFiles.canonicalPath() !== null) {
        setNote(t("bootstrap.soundsSaved"));
        void projectFiles.saveProject().catch(() => undefined);
      } else {
        setNote(t("bootstrap.soundsSavedHint"));
      }

      return;
    }

    apply(SoundDrawerCommands.setPatch(view.editor.name, draft));
  };

  const commitFm = (params: DxParams): void => {
    const gainDb = fm?.gainDb ?? 0;

    if (view.editor.kind === "patch") {
      apply(SoundDrawerCommands.setPatch(view.editor.name, DxRecipePrinter.print(params, " | ", gainDb)));

      return;
    }

    if (view.editor.kind === "project") {
      projectFiles.assets.setSound(view.editor.name, DxRecipePrinter.print(params, "\n", gainDb));
      refreshAssets();
    }
  };

  const editFm = (): void => {
    if (track !== null && fm !== null && view.editor.kind === "declare") {
      apply(SoundDrawerCommands.declarePatch(track, view.editor.name, DxRecipePrinter.print(fm.params, " | ", fm.gainDb)));
    }
  };

  const editorTitle = (): string => {
    if (view.editor.kind === "patch") {
      return t("bootstrap.soundDrawerPatch", { name: view.editor.name });
    }

    return view.editor.kind === "project" ? t("bootstrap.soundDrawerProject", { name: view.editor.name }) : "";
  };

  const editorAction = (): string => {
    if (view.editor.kind === "project") {
      return t("bootstrap.soundsSave");
    }

    return t("bootstrap.soundDrawerApplyPatch");
  };

  const pluginSound = view.sound.startsWith("plugin/") ? view.sound : null;
  const userSound = InstalledSoundId.packId(view.sound)?.startsWith(USER_PACK_PREFIX) === true ? view.sound : null;
  const pluginId = parsed.plugins.find((plugin) => pluginSound?.startsWith(`plugin/${plugin.slug}/`) === true)?.id ?? null;
  const trackChain = parsed.tracks.find((entry) => entry.name === track)?.chain ?? null;
  const pluginChain = trackChain?.startsWith("plugin/") === true ? trackChain : null;
  const pluginChainId = parsed.plugins.find((plugin) => pluginChain?.startsWith(`plugin/${plugin.slug}/`) === true)?.id ?? null;
  const project = projectFiles.current();
  const song = projectFiles.currentSong();

  if (track === null) {
    return (
      <div className="h-full" data-testid="sound-drawer">
        <DrawerEmptyState description={t("bootstrap.soundDrawerSelectTrack")} icon={AudioWaveform} title={t("bootstrap.soundDrawerSelectTrackTitle")} />
      </div>
    );
  }

  const pluginPresets = plugins !== null && plugins.services.index.allPresets().length > 0 ? plugins.services.presets : null;
  const showEditor = view.editor.kind === "patch" || view.editor.kind === "project";
  const pluginSections = pluginTracks !== undefined && project !== null && song !== null;
  const hasSide = showEditor || (pluginSections && (pluginSound !== null || pluginChain !== null || userSound !== null));

  const owner = parsed.tracks.find((entry) => entry.name === chain?.owner);
  const chainGroup = SOUND_CHAIN_GROUPS.find((group) => group.chains.some((id) => id === chain?.effective))?.id;
  const gearFinish = chainGroup !== undefined && SOUND_CHAIN_GEAR_GROUPS.has(chainGroup);
  const gearShown = owner !== undefined && (owner.amp !== null || owner.cab !== null || parsed.gear.length > 0 || gearFinish);
  const hasControls = view.macros.length > 0 || (chain?.controls.length ?? 0) > 0;

  return (
    <div className="flex h-full min-h-0 gap-3 p-3" data-testid="sound-drawer">
      <DrawerCard className="w-[38rem] min-w-[27rem] shrink overflow-y-auto" icon={Music2} testId="sound-drawer-browser" title={t("bootstrap.soundDrawerTitle")}>
        <SoundBrowser
          importBank={importBank}
          pluginPresets={pluginPresets}
          role={view.role}
          score={parsed}
          sound={view.sound}
          track={track}
          trial={trial}
          voices={projectVoices}
        />
      </DrawerCard>
      <DrawerCard className="min-w-[22rem] flex-1 overflow-y-auto" icon={SlidersHorizontal} testId="sound-drawer-macros" title={t("bootstrap.soundDrawerControls")}>
        <div className="flex flex-col gap-4">
          {scratchRecords.length > 0 && <ScratchRecordsRow records={scratchRecords} sound={view.sound} />}
          <DrawerGroup className="first:border-t-0 first:pt-0" hint={t("bootstrap.soundSectionControlsHint")} icon={Gauge} testId="sound-section-controls" title={t("bootstrap.soundSectionControls")}>
            {!hasControls && <span className="text-sm text-muted-foreground">{t("bootstrap.inspectorNoMacros")}</span>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(19rem,100%),1fr))] gap-2">
              {view.macros.map((macro) => (
                <SoundControlCard
                  key={macro.key}
                  ariaLabel={`${track}.${macro.name}`}
                  display={macro.display}
                  format={macro.format}
                  inactive={!macro.active || (chain?.deadTargets.includes(macro.target) ?? false)}
                  label={MacroLabel.of(macro.name)}
                  target={macro.target}
                  testId={`sound-macro-${macro.name}`}
                  value01={macro.value01}
                  onCommit={(value01) => commitMacro(macro, value01)}
                />
              ))}
              {(chain?.controls ?? []).map((control) => (
                <SoundControlCard
                  key={`chain:${control.name}`}
                  ariaLabel={`${track}.${control.name}`}
                  display={control.value01.toFixed(2)}
                  inactive={false}
                  label={MacroLabel.of(control.name)}
                  target={control.target}
                  testId={`sound-chain-control-${control.name}`}
                  value01={control.value01}
                  onCommit={(value01) => apply(SoundDrawerCommands.declareChainControl(track, control, value01, new Set(view.macros.map((macro) => macro.name))))}
                />
              ))}
            </div>
          </DrawerGroup>
          {chain !== null && (
            <DrawerGroup className="first:border-t-0 first:pt-0" hint={t("bootstrap.soundSectionChainHint")} icon={Wand2} testId="sound-section-chain" title={t("bootstrap.soundSectionChain")}>
              <SoundChainRow
                view={chain}
                onChange={(next) =>
                  apply(SoundDrawerCommands.setChain(chain.owner, next))}
              />
            </DrawerGroup>
          )}
          {chain !== null && gearShown && (
            <DrawerGroup className="first:border-t-0 first:pt-0" hint={t("bootstrap.soundSectionGearHint")} icon={Speaker} testId="sound-section-gear" title={t("bootstrap.soundSectionGear")}>
              <SoundGearRow projectFiles={projectFiles} score={parsed} track={chain.owner} onApply={apply} onNote={setNote} />
            </DrawerGroup>
          )}
          {pluginSections && pluginSound !== null && <SoundPluginControls actions={pluginTracks} pluginId={pluginId} project={project} sound={pluginSound} />}
          {pluginSections && pluginChain !== null && <SoundPluginControls actions={pluginTracks} pluginId={pluginChainId} project={project} sound={pluginChain} target="chain" />}
          {fm !== null && <SoundFmSection view={fm} onChange={commitFm} onEdit={editFm} />}
          {note !== null && (
            <p className="text-xs text-muted-foreground" data-testid="sound-drawer-note">
              {note}
            </p>
          )}
        </div>
      </DrawerCard>
      {hasSide && (
        <div className="flex w-[23rem] shrink-0 flex-col gap-3 overflow-y-auto [&>*]:shrink-0" data-testid="sound-drawer-side">
          {pluginSections && userSound !== null && <UserLibraryTrackSection actions={pluginTracks} song={song} sound={userSound} track={track} />}
          {pluginSections && pluginSound !== null && <PluginTrackSection actions={pluginTracks} pluginId={pluginId} project={project} song={song} sound={pluginSound} track={track} />}
          {pluginSections && pluginChain !== null && (
            <PluginTrackSection actions={pluginTracks} pluginId={pluginChainId} project={project} song={song} sound={pluginChain} target="chain" track={track} />
          )}
          {showEditor && (
            <DrawerCard className="shrink-0" hint={t("bootstrap.soundDrawerEditorHint")} icon={FileCode} testId="sound-drawer-editor" title={editorTitle()}>
              <Textarea
                aria-label={editorTitle()}
                className="min-h-28 resize-y font-mono text-[13px]"
                readOnly={locked}
                spellCheck={false}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className="flex items-center gap-2">
                <Button disabled={locked || !validation.valid} size="sm" onClick={saveEditor}>
                  {editorAction()}
                </Button>
                {validation.message !== null && (
                  <span className="text-xs text-muted-foreground" data-testid="sound-drawer-validation">
                    {validation.message}
                  </span>
                )}
              </div>
            </DrawerCard>
          )}
        </div>
      )}
    </div>
  );
}
