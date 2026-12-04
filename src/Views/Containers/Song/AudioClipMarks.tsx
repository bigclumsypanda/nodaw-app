import { cn } from "@/Views/Lib/Cn/cn";
import { AUDIO_CLIP_DRAG } from "@/Views/Models/Song/Config/AudioClipDragConfig";

export function AudioClipFade({ side, width, handle, active }: { readonly side: "in" | "out"; readonly width: number; readonly handle: boolean; readonly active: boolean })
{
  return (
    <>
      {width >= 2 && (
        <svg
          aria-hidden="true"
          className={cn("pointer-events-none absolute inset-y-0 text-foreground", side === "in" ? "left-0" : "right-0")}
          data-testid={`song-audio-clip-fade-${side}`}
          preserveAspectRatio="none"
          style={{ width }}
          viewBox="0 0 100 100"
        >
          <polygon className={active ? "fill-primary/25" : "fill-background/45"} points={side === "in" ? "0,0 100,0 0,100" : "0,0 100,0 100,100"} />
          <line stroke="currentColor" strokeOpacity={0.7} strokeWidth={1.5} vectorEffect="non-scaling-stroke" x1={0} x2={100} y1={side === "in" ? 100 : 0} y2={side === "in" ? 0 : 100} />
        </svg>
      )}
      {handle && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-0.5 size-2.5 -translate-x-1/2 rounded-full border border-background bg-foreground shadow-sm transition-transform",
            active && "scale-125 bg-primary",
          )}
          style={side === "in" ? { left: Math.max(5, width) } : { left: `calc(100% - ${Math.max(5, width)}px)` }}
        />
      )}
    </>
  );
}

export function AudioClipGainLine({ gain, label, active }: { readonly gain: number; readonly label: string | null; readonly active: boolean })
{
  const range = AUDIO_CLIP_DRAG.maxGainDb - AUDIO_CLIP_DRAG.minGainDb;
  const top = (1 - (gain - AUDIO_CLIP_DRAG.minGainDb) / range) * 100;

  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0" data-testid="song-audio-clip-gain-line" style={{ top: `${top}%` }}>
      <span className={cn("absolute inset-x-0 border-t border-dashed", active ? "border-primary" : "border-foreground/60")} />
      {label !== null && (
        <span className={cn("absolute left-1 -translate-y-full rounded px-1 text-[9px] font-medium tabular-nums", active ? "bg-primary text-primary-foreground" : "bg-background/80 text-foreground")}>
          {label}
        </span>
      )}
    </span>
  );
}

export function AudioClipCutLine({ left, label, trims }: { readonly left: number; readonly label: string; readonly trims: boolean })
{
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-10" data-testid="song-audio-clip-cut" style={{ left }}>
      <span className={cn("absolute inset-y-0 -left-px w-0.5", trims ? "bg-warning" : "bg-primary")} />
      <span
        className={cn(
          "absolute bottom-1 left-1.5 rounded px-1 text-[9px] font-medium whitespace-nowrap shadow-sm",
          trims ? "bg-warning text-warning-foreground" : "bg-primary text-primary-foreground",
        )}
      >
        {label}
      </span>
    </span>
  );
}

export function AudioClipReadout({ text, left }: { readonly text: string; readonly left: number })
{
  return (
    <span
      className="pointer-events-none absolute top-0 z-30 -translate-x-1/2 -translate-y-1/2 rounded-md border bg-popover px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-popover-foreground tabular-nums shadow-md"
      data-testid="song-audio-clip-readout"
      style={{ left }}
    >
      {text}
    </span>
  );
}
