import { cn } from "@/Views/Lib/Cn/cn";
import type { InstrumentGlyph } from "@/Views/Models/Plugins/Interfaces/InstrumentGlyph";

export function InstrumentGlyphIcon({ glyph, className }: { readonly glyph: InstrumentGlyph; readonly className?: string })
{
  return (
    <svg
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
    >
      {glyph.layers.map((layer, at) => (
        <g key={at} transform={layer.rotate === undefined ? undefined : `rotate(${layer.rotate} 12 12)`}>
          {layer.paths.map((path) => <path key={path} d={path} />)}
        </g>
      ))}
    </svg>
  );
}
