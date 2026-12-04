import { GearSearch } from "@/Application/Gear/Models/GearSearch";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";

import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import type { MusicToolContext } from "./MusicToolContext";

export class GearChoices
{
  static outcome(context: MusicToolContext, kind: "amp" | "cab", query: string, limit: number): NoDawToolOutcome
  {
    const snapshot = context.snapshot();
    const declared = snapshot.ok ? ScoreParseMemo.parse(snapshot.score).gear.filter((entry) => entry.kind === kind) : [];
    const library = context.gear === undefined ? [] : context.gear.library.snapshot().items.filter((item) => item.kind === kind);
    const { items, partial } = GearSearch.rank(library, { text: query, kind, limit });
    const what = kind === "amp" ? "amp captures" : "cabinet IRs";

    return {
      ok: true,
      summary: `${items.length} of the library's ${library.length} ${what} found${
        partial && items.length > 0 ? " (none held every word: the closest by words first)" : ""
      }; the song declares ${declared.length}.`,
      data: {
        [kind]: items.map((item) => ({ id: item.id, name: item.name, about: GearSearch.facts(item) })),
        declared: declared.map((entry) => ({ alias: entry.alias, asset: entry.asset })),
        guidance:
          `Put one on a track with set_sound ${kind}=<id> (the file is copied into the project) or ${kind}=<declared alias>; ${kind}=none removes the chain's ${kind}. Prefer the user's own ${what} for DI guitars and basses and say which one you chose.${
            GearChoices.empty(library.length, items.length, kind)
          }`,
      },
    };
  }

  private static empty(held: number, found: number, kind: "amp" | "cab"): string
  {
    if (found > 0) {
      return "";
    }

    if (held === 0) {
      return " The library is empty: tell the user to add .nam captures and .wav cabinet IRs on the Plugins page.";
    }

    return ` No ${kind} matched these words: try a make, model or tone word (Mesa, 5150, clean, crunch, high gain), or list them all with browse_sounds path=${kind}.`;
  }
}
