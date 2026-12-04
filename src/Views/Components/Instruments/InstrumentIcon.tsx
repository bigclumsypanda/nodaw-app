import type { Instrument } from "@/Application/Instruments/Types/Instrument";
import { INSTRUMENT_GLYPHS } from "@/Views/Models/Instruments/Config/InstrumentGlyphs";

import { InstrumentGlyphIcon } from "./InstrumentGlyphIcon";

export function InstrumentIcon({ instrument, className }: { readonly instrument: Instrument; readonly className?: string })
{
  return <InstrumentGlyphIcon className={className} glyph={INSTRUMENT_GLYPHS[instrument]} />;
}
