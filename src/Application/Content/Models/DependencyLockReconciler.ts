import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import type { ProjectDependencyLock } from "@/Domain/Project/Types/ProjectDependencyLock";
import { InstalledSoundId } from "./InstalledSoundId";

export class DependencyLockReconciler
{
  static reconcile(scoreTexts: readonly string[], inventory: ContentLookup, existing: readonly ProjectDependencyLock[]): readonly ProjectDependencyLock[]
  {
    const used = DependencyLockReconciler.usedPacks(scoreTexts, inventory);

    if (used === null) {
      return existing;
    }

    const previous = new Map(existing.map((dependency) => [dependency.id, dependency]));
    const next: ProjectDependencyLock[] = [];

    for (const packId of used) {
      const entry = inventory.lookup(packId);

      if (entry !== null) {
        next.push({ id: entry.id, version: entry.version, hash: entry.hash, ...(entry.origin === undefined ? {} : { origin: entry.origin }) });

        continue;
      }

      const kept = previous.get(packId);

      if (kept !== undefined) {
        next.push(kept);
      }
    }

    next.sort((left, right) => left.id.localeCompare(right.id));

    if (DependencyLockReconciler.same(next, existing)) {
      return existing;
    }

    return next;
  }

  private static usedPacks(scoreTexts: readonly string[], inventory: ContentLookup): readonly string[] | null
  {
    try {
      const used = new Set<string>();

      const add = (sound: string | null): void => {
        if (sound === null || sound === "") {
          return;
        }

        const instrumentId = InstalledSoundId.instrumentId(sound);
        const installed = instrumentId === null ? null : inventory.instrument(instrumentId);
        const packId = installed?.pack.id ?? InstalledSoundId.packId(sound);

        if (packId !== null) {
          used.add(packId);
        }
      };

      for (const text of scoreTexts) {
        const score = ScoreParseMemo.parse(text);

        for (const track of score.tracks) {
          add(track.sound);
        }

        for (const layer of score.layers) {
          const parent = score.tracks.find((track) => track.name === layer.parent);

          add(layer.sound ?? parent?.sound ?? null);
        }

        for (const clip of score.clips) {
          const sample = clip.kind === "scratch" ? clip.params["sample"] : undefined;

          if (typeof sample === "string" && !sample.startsWith("take:") && !sample.startsWith("asset:")) {
            add(sample);
          }
        }
      }

      return [...used].sort();
    } catch {
      return null;
    }
  }

  private static same(left: readonly ProjectDependencyLock[], right: readonly ProjectDependencyLock[]): boolean
  {
    if (left.length !== right.length) {
      return false;
    }

    return left.every((entry, index) => {
      const other = right[index];

      return other !== undefined && entry.id === other.id && entry.version === other.version && entry.hash === other.hash && entry.origin === other.origin;
    });
  }
}
