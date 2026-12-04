import { InstrumentIcon } from "@/Views/Components/Instruments/InstrumentIcon";
import { InstrumentKindIcon } from "@/Views/Components/Plugins/InstrumentKindIcon";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SoundGlyph } from "@/Views/Models/Song/Types/SoundGlyph";

export function SoundGlyphIcon({ glyph, className }: { readonly glyph: SoundGlyph; readonly className?: string })
{
  if ("instrument" in glyph) {
    return <InstrumentIcon className={className} instrument={glyph.instrument} />;
  }

  if ("kind" in glyph) {
    return <InstrumentKindIcon className={className} kind={glyph.kind} />;
  }

  const Icon = glyph.icon;

  return <Icon aria-hidden="true" className={cn("size-4 shrink-0", className)} />;
}
