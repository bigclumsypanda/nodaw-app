import type { SoundShelfEntry } from "@/Application/Audio/Interfaces/SoundShelfEntry";
import type { SoundShelfListing } from "@/Application/Audio/Interfaces/SoundShelfListing";
import type { SoundShelfPage } from "@/Application/Audio/Interfaces/SoundShelfPage";
import type { GearItem } from "@/Application/Gear/Interfaces/GearItem";
import { GearSearch } from "@/Application/Gear/Models/GearSearch";

export class GearShelves
{
  private readonly items: readonly GearItem[];

  constructor(items: readonly GearItem[])
  {
    this.items = items;
  }

  entries(): SoundShelfEntry[]
  {
    return (["amp", "cab"] as const)
      .map((kind) => ({ kind, count: this.items.filter((item) => item.kind === kind).length }))
      .filter((shelf) => shelf.count > 0)
      .map((shelf) => ({ path: shelf.kind, title: GearShelves.title(shelf.kind), count: shelf.count, note: "the user's library; put one on a track with set_sound" }));
  }

  browse(path: string, page: SoundShelfPage): SoundShelfListing | null
  {
    if (path !== "amp" && path !== "cab") {
      return null;
    }

    const items = this.items.filter((item) => item.kind === path).sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
    const shown = items.slice(page.offset, page.offset + page.limit);
    const next = page.offset + shown.length < items.length ? page.offset + shown.length : null;

    return {
      kind: "sounds",
      path,
      title: GearShelves.title(path),
      total: items.length,
      offset: page.offset,
      sounds: shown.map((item) => ({ id: item.id, name: item.name, source: path === "amp" ? "amp capture" : "cabinet IR", about: GearSearch.facts(item) })),
      next,
    };
  }

  private static title(kind: "amp" | "cab"): string
  {
    return kind === "amp" ? "Amp captures" : "Cabinet IRs";
  }
}
