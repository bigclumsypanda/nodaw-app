import type { MixEntry } from "@/Domain/Music/Score/Types/ScoreAst";

import type { AutoMixDecisionKind } from "../Interfaces/AutoMixDecisionKind";
import type { FxChainCompilation } from "../Interfaces/FxChainCompilation";

export class TrackMixParams
{
  static optedOut(entry: MixEntry | undefined, own: Pick<FxChainCompilation, "compressor" | "lowCut" | "shelves"> | null = null): ReadonlySet<AutoMixDecisionKind>
  {
    const kinds: readonly AutoMixDecisionKind[] = ["trim", "comp", "hpf", "cuts", "tilt", "pan"];
    const off = new Set(kinds.filter((kind) => entry?.params[`auto${kind}`] === "off"));

    const shelves = TrackMixParams.number(entry, "brightness") !== null || own?.shelves === true;

    const owned: ReadonlyArray<[boolean, AutoMixDecisionKind]> = [
      [shelves, "tilt"],
      [own?.compressor === true, "comp"],
      [own?.lowCut === true, "hpf"],
    ];

    for (const [taken, kind] of owned) {
      if (taken) {
        off.add(kind);
      }
    }

    return off;
  }

  static number(entry: MixEntry | undefined, key: string): number | null
  {
    if (entry === undefined) {
      return null;
    }

    const value = entry.params[key];

    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  static unit(entry: MixEntry | undefined, key: string): number | null
  {
    const value = TrackMixParams.number(entry, key);

    return value === null ? null : Math.max(0, Math.min(1, value));
  }

  static clampPan(value: number): number
  {
    return Math.max(-1, Math.min(1, value));
  }
}
