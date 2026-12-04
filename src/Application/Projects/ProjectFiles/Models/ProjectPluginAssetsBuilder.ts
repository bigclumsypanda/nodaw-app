import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { ProjectPluginAssets } from "../Types/ProjectPluginAssets";

export class ProjectPluginAssetsBuilder
{
  static of(project: ProjectFile, withFrozen: boolean): ProjectPluginAssets
  {
    const states = new Set(project.pluginSounds.flatMap((sound) => sound.stateSha256 === null ? [] : [sound.stateSha256]));
    const embed = withFrozen && project.portable === "full";
    const hashes = new Set(project.songs.flatMap((song) => song.frozen.map((stem) => stem.hash)));

    return { states, frozen: embed ? [...hashes].map((hash) => ({ hash })) : [] };
  }
}
