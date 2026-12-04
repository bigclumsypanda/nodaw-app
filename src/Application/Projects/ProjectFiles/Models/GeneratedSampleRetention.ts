import { SCORE_GEAR_ASSET_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";

import { GENERATED_SAMPLE_PREFIX, REFERENCE_SAMPLE_PREFIX, SOUND_ASSET_REFERENCE } from "../../Config/ProjectAssetConfig";

export class GeneratedSampleRetention
{
  private readonly referencedBySongs: () => ReadonlySet<string>;

  constructor(referencedBySongs: () => ReadonlySet<string>)
  {
    this.referencedBySongs = referencedBySongs;
  }

  static kept(name: string, referenced: ReadonlySet<string>, played: ReadonlySet<string>): boolean
  {
    if (name.startsWith(REFERENCE_SAMPLE_PREFIX) || SCORE_GEAR_ASSET_PATTERN.test(name)) {
      return referenced.has(name);
    }

    if (name.startsWith(GENERATED_SAMPLE_PREFIX)) {
      return played.has(name) || referenced.has(name);
    }

    return true;
  }

  static played(sounds: Iterable<string>): ReadonlySet<string>
  {
    const names = new Set<string>();

    for (const text of sounds) {
      for (const match of text.matchAll(SOUND_ASSET_REFERENCE)) {
        names.add(match[1] ?? "");
      }
    }

    return names;
  }

  unplayed(names: Iterable<string>, sounds: Iterable<string>): string[]
  {
    const played = GeneratedSampleRetention.played(sounds);
    const songs = this.referencedBySongs();

    return [...names].filter((name) => name.startsWith(GENERATED_SAMPLE_PREFIX) && !played.has(name) && !songs.has(name));
  }
}
