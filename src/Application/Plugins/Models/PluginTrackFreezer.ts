import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { RenderPlanCompilation } from "@/Application/Audio/Interfaces/RenderPlanCompilation";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import type { ProjectFrozenStem } from "@/Domain/Project/Types/ProjectFrozenStem";

import { FREEZABLE_KINDS } from "../Config/PluginFreezeConfig";

export class PluginTrackFreezer
{
  private readonly port: Pick<PluginHostPort, "freezeTrack">;
  private readonly projectFiles: ProjectFileService;
  private readonly compile: (score: string, prepared?: PreparedTrackLookup | null) => RenderPlanCompilation;
  private readonly prepared: PreparedTrackLookup | null;

  constructor(
    port: Pick<PluginHostPort, "freezeTrack">,
    projectFiles: ProjectFileService,
    compile: (score: string, prepared?: PreparedTrackLookup | null) => RenderPlanCompilation,
    prepared: PreparedTrackLookup | null = null,
  )
  {
    this.port = port;
    this.projectFiles = projectFiles;
    this.compile = compile;
    this.prepared = prepared;
  }

  async freeze(track: string): Promise<ProjectFrozenStem>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const compilation = this.compile(this.projectFiles.activeSong().score);
    const fingerprint = compilation.plugins.fingerprints.get(track);
    const freezable = compilation.plan.tracks.some((entry) => entry.id === track && FREEZABLE_KINDS.has(entry.instrument.kind));

    if (fingerprint === undefined || !freezable) {
      throw new Error(`Track \`${track}\` plays neither an installed plugin nor your own library; only those can be frozen.`);
    }

    const result = await this.port.freezeTrack(compilation.plan, track, this.preparedStem(compilation.plan, track));

    ProjectStampGuard.assertCurrent(this.projectFiles, stamp, `the freeze of ${track}`);

    const song = this.projectFiles.activeSong();

    if (this.compile(song.score).plugins.fingerprints.get(track) !== fingerprint) {
      throw new Error(`Track \`${track}\` changed while it was frozen; freeze it again.`);
    }

    const stem: ProjectFrozenStem = { track, hash: result.hash, fingerprint, frames: result.frames };
    const frozen = [...song.frozen.filter((entry) => entry.track !== track), stem];

    this.projectFiles.update(ProjectSongEdits.withFrozen(this.projectFiles.get(), song.id, frozen, new Date().toISOString()), `freeze ${track}`, "plugin-freeze");

    return stem;
  }

  private preparedStem(plan: RenderPlan, track: string): string | null
  {
    const store = this.prepared;
    const instrument = plan.tracks.find((entry) => entry.id === track)?.instrument;

    if (store === null || instrument === undefined || instrument.gainDb !== 0) {
      return null;
    }

    const naming: PreparedTrackLookup = { mode: store.mode, live: (id) => store.live(id), find: () => null };
    const candidate = this.compile(this.projectFiles.activeSong().score, naming).renderAhead.tracks.find((entry) => entry.track === track);

    return candidate?.chain === 0 ? store.find(candidate.request.key) : null;
  }

  unfreeze(track: string): void
  {
    const song = this.projectFiles.activeSong();

    if (song.frozen.some((entry) => entry.track === track)) {
      const frozen = song.frozen.filter((entry) => entry.track !== track);

      this.projectFiles.update(ProjectSongEdits.withFrozen(this.projectFiles.get(), song.id, frozen, new Date().toISOString()), `unfreeze ${track}`, "plugin-freeze");
    }
  }
}
