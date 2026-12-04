import { Ellipsis } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { useTranslation } from "react-i18next";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { useElementSize } from "@/Views/Hooks/Song/useElementSize";
import { cn } from "@/Views/Lib/Cn/cn";
import { APP_NAVIGATION_SECONDARY } from "@/Views/Models/App/Config/AppNavigationItems";
import type { AppNavigationItem } from "@/Views/Models/App/Interfaces/AppNavigationItem";
import type { AppNavigationRailProps } from "@/Views/Models/App/Interfaces/AppNavigationRailProps";
import { NavigationRailFit } from "@/Views/Models/App/Models/NavigationRailFit";

export function AppNavigationRail({ view, primary, onNavigate }: AppNavigationRailProps)
{
  const { t } = useTranslation("home");
  const rail = useRef<HTMLElement>(null);
  const { height } = useElementSize(rail);
  const layout = NavigationRailFit.of(height, primary.length, APP_NAVIGATION_SECONDARY.length);
  const settings = APP_NAVIGATION_SECONDARY.length - 1;
  const moved = APP_NAVIGATION_SECONDARY.slice(settings - layout.overflow, settings);
  const shown = APP_NAVIGATION_SECONDARY.filter((item) => !moved.includes(item));
  const movedActive = moved.some((item) => item.view === view);

  const face = (Icon: LucideIcon, caption: string, active: boolean): ReactNode => (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "flex items-center justify-center bg-sidebar-accent/45 text-sidebar-foreground/75 ring-sidebar-foreground/15 transition-[color,background-color,box-shadow] group-hover/rail:bg-sidebar-accent group-hover/rail:text-sidebar-accent-foreground group-hover/rail:ring-1",
          layout.dense ? "size-8 rounded-md" : "size-10 rounded-lg",
          active && "bg-primary/15 text-primary ring-1 ring-primary/40 group-hover/rail:bg-primary/20 group-hover/rail:text-primary",
        )}
      >
        <Icon className={layout.dense ? "size-4" : "size-5"} strokeWidth={1.75} />
      </span>
      <span
        className={cn(
          "max-w-full truncate px-1 leading-tight text-sidebar-foreground/70 transition-colors group-hover/rail:text-sidebar-foreground",
          layout.dense ? "text-[10px]" : "text-[11px]",
          active && "font-medium text-foreground",
        )}
      >
        {caption}
      </span>
    </>
  );

  const itemClass = cn("group/rail flex w-full flex-col items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring", layout.dense ? "gap-0.5 py-0.5" : "gap-1 py-1");

  const renderItem = (item: AppNavigationItem) => {
    const label = t(`shell.views.${item.view}`);
    const active = item.view === view;

    return (
      <button
        key={item.view}
        aria-current={active ? "page" : undefined}
        aria-label={label}
        className={itemClass}
        data-testid={`nav-${item.view}`}
        data-tip-anchor={`nav-${item.view}`}
        title={label}
        type="button"
        onClick={() => onNavigate(item.view)}
      >
        {face(item.icon, t(`shell.railViews.${item.view}`), active)}
      </button>
    );
  };

  const more = moved.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label={t("shell.railMore")} className={itemClass} data-testid="nav-more" title={t("shell.railMore")} type="button">
          {face(Ellipsis, t("shell.railMoreShort"), movedActive)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="right">
        {moved.map((item) => {
          const Icon = item.icon;

          return (
            <DropdownMenuItem key={item.view} className={cn(item.view === view && "font-medium text-primary")} data-testid={`nav-more-${item.view}`} onSelect={() => onNavigate(item.view)}>
              <Icon aria-hidden="true" />
              {t(`shell.views.${item.view}`)}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <nav
      ref={rail}
      aria-label={t("shell.navigation")}
      className={cn("flex w-[76px] shrink-0 flex-col items-center overflow-y-auto border-r-2 border-foreground/20 bg-sidebar px-1.5 py-3", layout.dense ? "gap-1" : "gap-2")}
      data-testid="app-navigation"
    >
      {primary.map(renderItem)}
      <div className={cn("mt-auto flex w-full flex-col items-center border-t border-sidebar-border pt-3", layout.dense ? "gap-1" : "gap-2")}>
        {shown.slice(0, shown.length - 1).map(renderItem)}
        {more}
        {shown.slice(shown.length - 1).map(renderItem)}
      </div>
    </nav>
  );
}
