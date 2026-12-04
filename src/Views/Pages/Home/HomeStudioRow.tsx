import { BookOpen, Cable, Library, Plug, Puzzle, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import type { AppView } from "@/Views/Models/App/Types/AppView";
import type { HomeOverview } from "@/Views/Models/Home/Interfaces/HomeOverview";
import type { HomeStudioTile } from "@/Views/Models/Home/Interfaces/HomeStudioTile";

export function HomeStudioRow({ overview, onNavigate }: { readonly overview: HomeOverview; readonly onNavigate: (view: AppView) => void })
{
  const { t } = useTranslation("home");
  const count = (value: number | null): string | null => (value === null ? null : String(value));

  const tiles: readonly HomeStudioTile[] = [
    {
      id: "model",
      icon: Sparkles,
      value: overview.modelReady ? overview.model ?? t("homePage.studio.modelNone") : null,
      label: t("homePage.studio.model"),
      attention: overview.modelReady && overview.model === null,
      view: "providers",
    },
    { id: "skills", icon: BookOpen, value: count(overview.skills), label: t("homePage.studio.skills"), attention: false, view: "library" },
    { id: "mcpServers", icon: Cable, value: count(overview.mcpServers), label: t("homePage.studio.mcpServers"), attention: false, view: "library" },
    {
      id: "server",
      icon: Plug,
      value: overview.serverPort === null ? t("homePage.studio.serverOff") : t("homePage.studio.serverOn", { port: overview.serverPort }),
      label: t("homePage.studio.server"),
      attention: false,
      view: "mcp",
    },
    { id: "packs", icon: Library, value: count(overview.packs), label: t("homePage.studio.packs"), attention: overview.packs === 0, view: "content" },
    { id: "plugins", icon: Puzzle, value: count(overview.plugins), label: t("homePage.studio.plugins"), attention: false, view: "plugins" },
  ];

  return (
    <section aria-label={t("homePage.studio.title")} className="grid grid-cols-3 gap-2 xl:grid-cols-6" data-testid="home-studio">
      {tiles.map((tile) => {
        const Icon = tile.icon;

        return (
          <button
            key={tile.id}
            className="group/tile flex min-w-0 items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-left shadow-xs outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
            data-testid={`home-studio-${tile.id}`}
            type="button"
            onClick={() => onNavigate(tile.view)}
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground transition-colors group-hover/tile:text-foreground",
                tile.attention && "bg-warning/15 text-warning group-hover/tile:text-warning",
              )}
            >
              <Icon className="size-[18px]" strokeWidth={1.75} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className={cn("truncate text-sm font-semibold tabular-nums", tile.value === null && "text-muted-foreground")}>{tile.value ?? "…"}</span>
              <span className="truncate text-xs text-muted-foreground">{tile.label}</span>
            </span>
          </button>
        );
      })}
    </section>
  );
}
