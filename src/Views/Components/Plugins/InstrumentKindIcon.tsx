import type { InstrumentKind } from "@/Application/Plugins/Types/InstrumentKind";
import { InstrumentGlyphIcon } from "@/Views/Components/Instruments/InstrumentGlyphIcon";
import { INSTRUMENT_KIND_GLYPHS } from "@/Views/Models/Plugins/Config/InstrumentKindGlyphs";

export function InstrumentKindIcon({ kind, className }: { readonly kind: InstrumentKind; readonly className?: string })
{
  return <InstrumentGlyphIcon className={className} glyph={INSTRUMENT_KIND_GLYPHS[kind]} />;
}
