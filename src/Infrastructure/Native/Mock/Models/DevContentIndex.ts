import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

export class DevContentIndex
{
  static async load(url: string): Promise<ContentPackSummary[]>
  {
    try {
      const response = await fetch(url);

      if (!response.ok) {
        return [];
      }

      const packs: unknown = await response.json();

      if (!Array.isArray(packs)) {
        return [];
      }

      return packs
        .filter((pack): pack is ContentPackSummary => DevContentIndex.isPack(pack))
        .map((pack) => ({ ...pack, instruments: pack.instruments.filter((instrument) => instrument.bank !== undefined || instrument.portable === true) }))
        .filter((pack) => pack.instruments.length > 0);
    } catch {
      return [];
    }
  }

  private static isPack(value: unknown): boolean
  {
    if (typeof value !== "object" || value === null) {
      return false;
    }

    const record = value as Record<string, unknown>;

    return typeof record["id"] === "string" && typeof record["hash"] === "string" && Array.isArray(record["instruments"]);
  }
}
