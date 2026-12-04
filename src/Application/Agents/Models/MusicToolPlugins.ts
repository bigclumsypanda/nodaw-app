import type { PluginSoundDetails } from "@/Application/Plugins/Interfaces/PluginSoundDetails";
import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";
import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginLibraryAssigner } from "@/Application/Plugins/Models/PluginLibraryAssigner";
import { PluginPresetAssigner } from "@/Application/Plugins/Models/PluginPresetAssigner";
import { PluginSoundInspector } from "@/Application/Plugins/Models/PluginSoundInspector";
import { PluginSoundService } from "@/Application/Plugins/Models/PluginSoundService";
import { PresetOrigin } from "@/Application/Plugins/Models/PresetOrigin";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginAuditionSound } from "../Interfaces/PluginAuditionSound";
import type { PluginEffectBatch } from "../Interfaces/PluginEffectBatch";
import type { PluginSlotRequest } from "../Interfaces/PluginSlotRequest";
import type { PluginSoundBatch } from "../Interfaces/PluginSoundBatch";
import type { RankedSoundCandidate } from "../Interfaces/RankedSoundCandidate";
import type { MusicToolContext } from "./MusicToolContext";
import { PluginEffectSlots } from "./PluginEffectSlots";
import { PluginLibraryMatches } from "./PluginLibraryMatches";
import { PluginParamRangeGuard } from "./PluginParamRangeGuard";
import { PluginSoundAssignments } from "./PluginSoundAssignments";
import { PluginSoundMatcher } from "./PluginSoundMatcher";
import { PluginSoundTuner } from "./PluginSoundTuner";

export class MusicToolPlugins
{
  private readonly services: PluginToolServices;
  private readonly assigner: PluginPresetAssigner;
  private readonly libraryAssigner: PluginLibraryAssigner;
  private readonly projectFiles: ProjectFileService;
  private readonly inspector: PluginSoundInspector;
  private readonly matcher: PluginSoundMatcher;
  private readonly effectSlots: PluginEffectSlots;
  private readonly assignments: PluginSoundAssignments;

  constructor(services: PluginToolServices, projectFiles: ProjectFileService)
  {
    this.services = services;
    this.projectFiles = projectFiles;
    this.inspector = new PluginSoundInspector(services.index, services.host);

    const sounds = new PluginSoundService(services.host, projectFiles, services.catalog);

    this.assigner = new PluginPresetAssigner(services.index, sounds, services.host, services.library);
    this.libraryAssigner = new PluginLibraryAssigner(services, projectFiles);
    this.effectSlots = new PluginEffectSlots({ index: services.index, sounds, assigner: this.assigner, library: this.libraryAssigner }, projectFiles);
    this.matcher = new PluginSoundMatcher(services, projectFiles);

    this.assignments = new PluginSoundAssignments(
      { index: services.index, assigner: this.assigner, library: this.libraryAssigner, tuner: new PluginSoundTuner(services.index, sounds, projectFiles) },
      projectFiles,
    );
  }

  index(): PluginIndex
  {
    return this.services.index;
  }

  candidates(query: { readonly text: string; readonly role: string | null; readonly limit: number }): RankedSoundCandidate[]
  {
    return this.matcher.candidates(query);
  }

  prioritize(presetIds: readonly string[]): void
  {
    this.services.measuring?.prioritize(presetIds);
  }

  async details(reference: string, project: ProjectFile | null, filter: { readonly limit?: number; readonly query?: string } = {}): Promise<PluginSoundDetails>
  {
    if (PluginLibraryAssigner.isReference(reference)) {
      return PluginLibraryMatches.details(this.services.library, reference);
    }

    this.prioritize([reference]);

    const details = await this.inspector.details(reference, project, filter);

    return { ...details, ...PluginLibraryMatches.articulations(PluginSoundAssignments.projectSound(reference, project)?.articulations ?? null) };
  }

  forEffects(score: Score, project: ProjectFile, requests: readonly PluginSlotRequest[]): Promise<PluginEffectBatch>
  {
    return this.effectSlots.prepare(score, project, requests);
  }

  screen(context: Pick<MusicToolContext, "snapshot">, commands: ScoreCommand[]): { readonly commands: ScoreCommand[]; readonly rejected: string[] }
  {
    const snapshot = context.snapshot();

    if (!snapshot.ok) {
      return { commands, rejected: [] };
    }

    return PluginParamRangeGuard.screen(ScoreParseMemo.parse(snapshot.score), commands, this.services.index);
  }

  isCurrent(batch: Pick<PluginSoundBatch, "stamp">): boolean
  {
    return ProjectStampGuard.isCurrent(this.projectFiles, batch.stamp);
  }

  async auditionSound(reference: string, project: ProjectFile): Promise<PluginAuditionSound>
  {
    const installed = this.services.catalog.installed();
    const own = PluginSoundAssignments.projectSound(reference, project);

    if (own !== undefined) {
      return this.audible({ sound: own, installed, name: own.name, origin: installed.get(own.pluginId)?.name ?? own.pluginId });
    }

    if (PluginLibraryAssigner.isReference(reference)) {
      const library = await this.libraryAssigner.sound(ScoreParseMemo.parse(this.projectFiles.currentSong()?.score ?? ""), project, reference);

      return this.audible({ sound: library.sound, installed, name: library.name, origin: library.pluginName });
    }

    const preset = this.services.index.preset(reference);
    const plugin = preset === undefined ? undefined : installed.get(preset.pluginId);

    if (preset === undefined || plugin === undefined || !this.services.index.usable(plugin.id)) {
      throw new Error("not a sound of an installed plugin; take one from find_sounds");
    }

    const slug = this.services.index.plugin(plugin.id)?.slug ?? "plugin";
    const name = PluginPresetAssigner.free(reference.slice(reference.lastIndexOf("/") + 1), new Set());

    const sound: ProjectPluginSound = {
      slug,
      name,
      pluginId: plugin.id,
      pluginVersion: plugin.version,
      origin: PresetOrigin.of(preset),
      params: {},
      stateSha256: null,
      description: "",
      articulations: null,
    };

    return this.audible({ sound, installed, name: preset.name, origin: plugin.name });
  }

  private audible(audition: PluginAuditionSound): PluginAuditionSound
  {
    const plugin = audition.installed.get(audition.sound.pluginId);

    if (plugin === undefined) {
      throw new Error("its plugin is not installed or switched off");
    }

    if (plugin.kind !== "instrument") {
      throw new Error(`${plugin.name} is an effect, not an instrument`);
    }

    return audition;
  }

  knows(reference: string, project: ProjectFile | null): boolean
  {
    return this.assigner.isPreset(reference)
      || (PluginLibraryAssigner.isReference(reference) && this.services.library.get(reference.slice(PluginLibraryAssigner.PREFIX.length)) !== undefined)
      || PluginSoundAssignments.projectSound(reference, project) !== undefined;
  }

  async forSetSound(
    score: Score,
    project: ProjectFile,
    entries: ReadonlyArray<Record<string, unknown>>,
  ): Promise<{ readonly batch: PluginSoundBatch | null; readonly handled: ReadonlySet<string> } | { readonly error: string }>
  {
    const requested = PluginSoundAssignments.requests(score, project, entries, (reference) => this.knows(reference, project));

    if ("error" in requested) {
      return requested;
    }

    if (requested.length === 0) {
      return { batch: null, handled: new Set() };
    }

    try {
      return { batch: await this.assignments.assign(score, project, requested), handled: new Set(requested.flatMap((entry) => (entry.preset === null ? [] : [entry.preset]))) };
    } catch (error) {
      return { error: `sounds: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
}
