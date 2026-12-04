import { cn } from "@/Views/Lib/Cn/cn";

interface StatusShareRowProps
{
  readonly label: string;
  readonly share: number;
  readonly figure: string;
  readonly tone?: string;
}

export function StatusShareRow({ label, share, figure, tone = "bg-primary" }: StatusShareRowProps)
{
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2">
      <span className="truncate">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
        <span className={cn("block h-full min-w-0.5 rounded-full transition-[width] duration-300", tone)} style={{ width: `${(Math.min(1, Math.max(0, share)) * 100).toFixed(1)}%` }} />
      </span>
      <span className="min-w-10 text-right text-muted-foreground tabular-nums">{figure}</span>
    </div>
  );
}
