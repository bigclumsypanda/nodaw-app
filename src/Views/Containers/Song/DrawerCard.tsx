import { cn } from "@/Views/Lib/Cn/cn";
import type { DrawerCardProps } from "@/Views/Models/Song/Interfaces/DrawerCardProps";

export function DrawerCard({ title, hint, icon: Icon, className, testId, tipTarget, children }: DrawerCardProps)
{
  return (
    <section className={cn("flex min-h-0 min-w-0 flex-col gap-3 rounded-lg border bg-background p-3", className)} data-testid={testId} data-tip-target={tipTarget}>
      <header className="flex flex-col gap-0.5">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          {Icon !== undefined && <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
          {title}
        </h3>
        {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
      </header>
      {children}
    </section>
  );
}
