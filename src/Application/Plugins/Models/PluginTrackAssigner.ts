import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginAssignment } from "../Interfaces/PluginAssignment";
import type { PluginLibrarySound } from "../Interfaces/PluginLibrarySound";
import type { PluginCatalog } from "./PluginCatalog";
import type { PluginIndex } from "./PluginIndex";
import { PluginLibraryAssigner } from "./PluginLibraryAssigner";
import { PluginPresetAssigner } from "./PluginPresetAssigner";
import { PluginPresetSearch } from "./PluginPresetSearch";
import type { PluginSoundLibrary } from "./PluginSoundLibrary";
import { PluginSoundService } from "./PluginSoundService";

export class PluginTrackAssigner
{
  private readonly index: PluginIndex;
  private readonly assigner: PluginPresetAssigner;
  private readonly library: PluginLibraryAssigner;
  private readonly sounds: PluginSoundLibrary;
  private readonly projectFiles: ProjectFileService;

  constructor(services: { readonly index: PluginIndex; readonly catalog: PluginCatalog; readonly host: PluginHostPort; readonly library: PluginSoundLibrary }, projectFiles: ProjectFileService)
  {
    this.index = services.index;
    this.projectFiles = projectFiles;
    this.assigner = new PluginPresetAssigner(services.index, new PluginSoundService(services.host, projectFiles, services.catalog), services.host, services.library);
    this.library = new PluginLibraryAssigner(services, projectFiles);
    this.sounds = services.library;
  }

  search(text: string, limit: number): IndexedPreset[]
  {
    return PluginPresetSearch.search(this.index, { text, role: null, limit });
  }

  searchEffects(text: string, limit: number): IndexedPreset[]
  {
    const effect = (preset: IndexedPreset): boolean => this.index.plugin(preset.pluginId)?.kind === "effect";

    return PluginPresetSearch.search(this.index, { text, role: null, limit: Number.MAX_SAFE_INTEGER }).filter(effect).slice(0, limit);
  }

  searchLibrary(text: string, limit: number): readonly PluginLibrarySound[]
  {
    return this.sounds.search(text).filter((sound) => this.index.usable(sound.pluginId)).slice(0, limit);
  }

  async assign(track: string, presetId: string): Promise<void>
  {
    await this.commit(async (score, project) => {
      if (PluginLibraryAssigner.isReference(presetId)) {
        return this.library.prepare(score, project, track, presetId);
      }

      return this.assigner.prepare(score, project, track, presetId);
    });
  }

  async addEffect(track: string, presetId: string): Promise<void>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const captured = (await this.assigner.captureEffect(this.activeScore(), this.projectFiles.get(), presetId)).sound;

    ProjectStampGuard.assertCurrent(this.projectFiles, stamp, "the plugin effect capture");

    const placed = PluginPresetAssigner.effectSlot(this.activeScore(), this.projectFiles.get(), track, captured);

    this.apply(placed);
  }

  private async commit(prepare: (score: Score, project: ProjectFile) => Promise<Pick<PluginAssignment, "commands" | "sound">>): Promise<void>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const assignment = await prepare(this.activeScore(), this.projectFiles.get());

    ProjectStampGuard.assertCurrent(this.projectFiles, stamp, "the plugin preset capture");
    this.apply(assignment);
  }

  private activeScore(): Score
  {
    return ScoreParser.parse({ text: this.projectFiles.activeSong().score });
  }

  private apply(assignment: Pick<PluginAssignment, "commands" | "sound">): void
  {
    const sound = assignment.sound;

    const projectEdit = (current: ProjectFile): ProjectFile => ({
      ...current,
      pluginSounds: [...current.pluginSounds.filter((entry) => entry.slug !== sound.slug || entry.name !== sound.name), sound],
    });

    const outcome = this.projectFiles.applyScoreTransaction(assignment.commands, { projectEdit });

    if (!outcome.ok) {
      throw new Error(outcome.error);
    }
  }
}
