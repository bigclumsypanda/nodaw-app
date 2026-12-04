import { cn } from "@/Views/Lib/Cn/cn";
import type { DrawerGroupProps } from "@/Views/Models/Song/Interfaces/DrawerGroupProps";

export function DrawerGroup({ title, hint, icon: Icon, className, testId, children }: DrawerGroupProps)
{
  return (
    <div className={cn("flex flex-col gap-2 border-t pt-3", className)} data-testid={testId}>
      <div className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          {Icon !== undefined && <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
          {title}
        </span>
        {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}
