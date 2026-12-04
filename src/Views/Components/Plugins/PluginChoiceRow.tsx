import type { PluginChoiceRowProps } from "@/Views/Models/Plugins/Interfaces/PluginChoiceRowProps";

export function PluginChoiceRow({ icon: Icon, label, aside, children }: PluginChoiceRowProps)
{
  return (
    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
      <div className="flex w-40 shrink-0 flex-col gap-0.5 pt-1.5">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
          {label}
        </span>
        {aside !== undefined && <span className="pl-5.5 text-xs text-muted-foreground">{aside}</span>}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
