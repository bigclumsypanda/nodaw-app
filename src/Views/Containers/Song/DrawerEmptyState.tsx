import type { DrawerEmptyStateProps } from "@/Views/Models/Song/Interfaces/DrawerEmptyStateProps";

export function DrawerEmptyState({ icon: Icon, title, description, testId }: DrawerEmptyStateProps)
{
  return (
    <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 p-6 text-center" data-testid={testId}>
      <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
