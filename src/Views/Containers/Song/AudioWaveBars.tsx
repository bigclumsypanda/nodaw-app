import { type CSSProperties, useMemo, useRef } from "react";

import { useElementSize } from "@/Views/Hooks/Song/useElementSize";
import { cn } from "@/Views/Lib/Cn/cn";
import { AudioClipWave } from "@/Views/Models/Song/Models/AudioClipWave";

export function AudioWaveBars(
  { wave, loudest = null, className, style }: { readonly wave: readonly number[]; readonly loudest?: number | null; readonly className?: string; readonly style?: CSSProperties },
)
{
  const box = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(box);
  const bars = useMemo(() => AudioClipWave.bars(wave, width, height, loudest), [wave, width, height, loudest]);

  return (
    <div ref={box} aria-hidden="true" className={cn("pointer-events-none absolute inset-0", className)} style={style}>
      <svg className="block" height={height} width={width}>
        {bars.map((bar) => <rect key={bar.x} fill="currentColor" height={bar.height} rx={bar.width / 2} width={bar.width} x={bar.x} y={bar.y} />)}
      </svg>
    </div>
  );
}
