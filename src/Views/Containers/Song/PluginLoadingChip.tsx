import { LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useLoadingPlugins } from "@/Views/Hooks/Plugins/useLoadingPlugins";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

export function PluginLoadingChip()
{
  const { t } = useTranslation("plugins");
  const names = useLoadingPlugins(usePlugins()?.services ?? null);

  if (names.length === 0) {
    return null;
  }

  const label = names.length === 1 ? t("loading.one", { name: names[0] }) : t("loading.many", { count: names.length });

  return (
    <span
      aria-label={label}
      className="flex h-7 min-w-0 shrink animate-in items-center gap-1.5 rounded-md bg-muted px-2 text-xs text-muted-foreground fade-in-0 duration-150"
      data-testid="plugin-loading"
      role="status"
      title={t("loading.hint")}
    >
      <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
      <span className="truncate @max-4xl:hidden">{label}</span>
    </span>
  );
}
