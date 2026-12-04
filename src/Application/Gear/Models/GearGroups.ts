import type { GearItem } from "../Interfaces/GearItem";

export class GearGroups
{
  static of(items: readonly GearItem[]): { readonly heading: string; readonly items: GearItem[] }[]
  {
    const groups = new Map<string, GearItem[]>();

    for (const item of items) {
      const heading = GearGroups.heading(item);

      groups.set(heading, [...(groups.get(heading) ?? []), item]);
    }

    return [...groups].map(([heading, grouped]) => ({ heading, items: grouped }));
  }

  private static heading(item: GearItem): string
  {
    const amp = item.amp;
    const word = amp === undefined ? null : (amp.toneType ?? amp.gearType);

    if (word !== null && word !== undefined && word !== "") {
      return word.charAt(0).toUpperCase() + word.slice(1);
    }

    const relative = item.path.slice(item.folder.length).replaceAll("\\", "/").split("/").filter(Boolean);

    return relative.length > 1 ? (relative.at(-2) ?? "") : (item.folder.split(/[\\/]/u).filter(Boolean).at(-1) ?? "");
  }
}
