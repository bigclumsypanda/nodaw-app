import { cn } from "@/Views/Lib/Cn/cn";
import type { WorkspacePageProps } from "@/Views/Models/App/Interfaces/WorkspacePageProps";

export function WorkspacePage({ testId, title, description, icon: Icon, children, layout = "card", actions, footer }: WorkspacePageProps)
{
  const sections = layout === "sections";

  return (
    <div className="nodaw-workspace-page h-full min-h-0 min-w-0 overflow-auto text-sm" data-testid={testId}>
      <div className={cn("flex w-full flex-col gap-6 px-8 py-8 animate-in fade-in duration-200", sections && "mx-auto max-w-6xl")}>
        <header className="flex items-start gap-4">
          <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Icon className="size-5" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
          </div>
          {actions}
        </header>
        {sections && <div className="flex min-w-0 flex-col gap-5">{children}</div>}
        {!sections && <div className="nodaw-workspace-card flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card shadow-xs">{children}</div>}
        {footer}
      </div>
    </div>
  );
}
