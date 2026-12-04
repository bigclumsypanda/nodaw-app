import type { GearEntry } from "@/Application/Ports/Interfaces/GearLibraryPort";
import { Sha256Hex } from "@/Shared/Lib/Models/Sha256Hex";

import { GEAR_SLUG_MAX } from "../Config/GearNamesConfig";

export class GearNames
{
  static slug(name: string): string
  {
    const slug = name
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, GEAR_SLUG_MAX)
      .replace(/-+$/u, "");

    return /^[a-z0-9]/u.test(slug) ? slug : `file-${slug}`.replace(/-+$/u, "");
  }

  static async asset(entry: Pick<GearEntry, "kind" | "name">, bytes: Uint8Array): Promise<string>
  {
    const hash = (await Sha256Hex.of(bytes)).slice(0, 8);

    return `${entry.kind}-${hash}-${GearNames.slug(entry.name)}.${entry.kind === "amp" ? "nam" : "wav"}`;
  }

  static alias(name: string, taken: ReadonlySet<string>): string
  {
    const slug = GearNames.slug(name);
    const base = (/^[a-z]/u.test(slug) ? slug : `g-${slug}`).slice(0, 28).replace(/-+$/u, "") || "gear";
    let alias = base === "none" || base === "default" ? `${base}-1` : base;

    for (let index = 2; taken.has(alias); index += 1) {
      alias = `${base}-${index}`;
    }

    return alias;
  }

  static pathTag(path: string, long = false): string
  {
    const lane = (seed: number): string => {
      let hash = seed;

      for (const char of path) {
        hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
      }

      return hash.toString(16).padStart(8, "0");
    };

    return long ? `${lane(0x811c9dc5)}${lane(0x5bd1e995)}` : lane(0x811c9dc5);
  }
}
