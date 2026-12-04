import { cn } from "@/Views/Lib/Cn/cn";
import { CONTEXT_USAGE } from "@/Views/Models/Chat/Config/ContextUsageConfig";
import type { ContextUsageRingProps } from "@/Views/Models/Chat/Interfaces/ContextUsageRingProps";
import type { ContextUsageTone } from "@/Views/Models/Chat/Types/ContextUsageTone";

const STROKE_TONES = {
  normal: "stroke-foreground",
  warning: "stroke-warning",
  critical: "stroke-destructive",
} satisfies Record<ContextUsageTone, string>;

export function ContextUsageRing({ percent, tone }: ContextUsageRingProps)
{
  const { ringSize: size, ringStroke: stroke } = CONTEXT_USAGE;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <svg aria-hidden="true" className="shrink-0 -rotate-90" height={size} viewBox={`0 0 ${size} ${size}`} width={size}>
      <circle className="stroke-muted" cx={size / 2} cy={size / 2} fill="none" r={radius} strokeWidth={stroke} />
      <circle
        className={cn("transition-[stroke-dashoffset,stroke] duration-300", STROKE_TONES[tone])}
        cx={size / 2}
        cy={size / 2}
        fill="none"
        r={radius}
        strokeDasharray={circumference}
        strokeDashoffset={circumference - (percent / 100) * circumference}
        strokeLinecap="round"
        strokeWidth={stroke}
      />
    </svg>
  );
}
