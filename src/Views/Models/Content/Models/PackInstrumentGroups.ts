import { INSTRUMENT_FAMILIES } from "@/Application/Instruments/Config/InstrumentsConfig";
import { InstrumentRecognizer } from "@/Application/Instruments/Models/InstrumentRecognizer";
import type { InstrumentFamily } from "@/Application/Instruments/Types/InstrumentFamily";
import type { ContentPackInstrument } from "@/Application/Ports/Interfaces/ContentPort";

import type { PackInstrumentGroup } from "../Interfaces/PackInstrumentGroup";
import type { PackInstrumentRow } from "../Interfaces/PackInstrumentRow";

export class PackInstrumentGroups
{
  private static readonly rows = new WeakMap<ContentPackInstrument, PackInstrumentRow>();

  static row(entry: ContentPackInstrument): PackInstrumentRow
  {
    const known = PackInstrumentGroups.rows.get(entry);

    if (known !== undefined) {
      return known;
    }

    const kit = entry.drumMap !== undefined && Object.keys(entry.drumMap).length > 1;
    const instrument = InstrumentRecognizer.of({ texts: [entry.name, entry.path, entry.id, entry.tags.join(" ")], kit, role: entry.roles[0] ?? null });
    const row = { entry, instrument, family: InstrumentRecognizer.family(instrument), name: PackInstrumentGroups.readable(entry.name) };

    PackInstrumentGroups.rows.set(entry, row);

    return row;
  }

  static families(entries: readonly ContentPackInstrument[]): readonly { readonly family: InstrumentFamily; readonly count: number }[]
  {
    const counts = new Map<InstrumentFamily, number>();

    for (const entry of entries) {
      const family = PackInstrumentGroups.row(entry).family;

      counts.set(family, (counts.get(family) ?? 0) + 1);
    }

    return INSTRUMENT_FAMILIES.filter((family) => counts.has(family)).map((family) => ({ family, count: counts.get(family) ?? 0 }));
  }

  static groups(entries: readonly ContentPackInstrument[]): readonly PackInstrumentGroup[]
  {
    const byFamily = new Map<InstrumentFamily, PackInstrumentRow[]>();

    for (const entry of entries) {
      const row = PackInstrumentGroups.row(entry);

      byFamily.set(row.family, [...(byFamily.get(row.family) ?? []), row]);
    }

    return INSTRUMENT_FAMILIES.flatMap((family) => {
      const rows = byFamily.get(family);

      return rows === undefined ? [] : [{ family, rows: rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) }];
    });
  }

  private static readable(name: string): string
  {
    return name.replace(/[_]+/gu, " ").replace(/\s+/gu, " ").trim();
  }
}
