import type { StatTileProps } from "@/Views/Models/App/Interfaces/StatTileProps";

export function StatTile({ icon: Icon, label, value, hint, testId }: StatTileProps)
{
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-lg border bg-background/60 px-4 py-3" data-testid={testId}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-col">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-lg font-semibold tabular-nums">{value}</span>
        {hint !== undefined && <span className="truncate text-xs text-muted-foreground" title={hint}>{hint}</span>}
      </div>
    </div>
  );
}
