import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { INSTRUMENT_FAMILIES } from "@/Application/Instruments/Config/InstrumentsConfig";
import type { TrackInstrumentSource } from "@/Application/Instruments/Interfaces/TrackInstrumentSource";
import { InstrumentRecognizer } from "@/Application/Instruments/Models/InstrumentRecognizer";
import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";

import type { InstrumentCount } from "../Interfaces/InstrumentCount";

export class InstrumentTally
{
  static of(tracks: readonly TrackInstrumentSource[], content: ContentLookup | null = null): readonly InstrumentCount[]
  {
    const counts = new Map<string, InstrumentCount>();

    for (const track of tracks) {
      const instrument = TrackInstrument.of(track, content);
      const known = counts.get(instrument);

      counts.set(instrument, { instrument, role: known?.role ?? track.role, count: (known?.count ?? 0) + 1 });
    }

    return [...counts.values()].sort((a, b) => InstrumentTally.rank(a) - InstrumentTally.rank(b));
  }

  private static rank(entry: InstrumentCount): number
  {
    return INSTRUMENT_FAMILIES.indexOf(InstrumentRecognizer.family(entry.instrument));
  }
}
