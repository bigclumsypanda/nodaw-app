import { cn } from "@/Views/Lib/Cn/cn";

export function VoiceContour({ segments, className }: { readonly segments: readonly (readonly { readonly x: number; readonly y: number }[])[]; readonly className?: string })
{
  if (segments.length === 0) {
    return null;
  }

  return (
    <div aria-hidden="true" className={cn("pointer-events-none absolute inset-0", className)}>
      <svg className="block size-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 100 100">
        {segments.map((points) => (
          <polyline
            key={`${points[0]?.x ?? 0}`}
            fill="none"
            points={(points.length === 1 ? [points[0], points[0]] : points).map((point) => `${((point?.x ?? 0) * 100).toFixed(2)},${((point?.y ?? 0) * 100).toFixed(2)}`).join(" ")}
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </div>
  );
}
