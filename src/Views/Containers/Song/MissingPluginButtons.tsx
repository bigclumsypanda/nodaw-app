import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { usePluginManagerSnapshot } from "@/Views/Hooks/Plugins/usePluginManagerSnapshot";
import type { MissingPluginButtonsProps } from "@/Views/Models/Song/Interfaces/MissingPluginButtonsProps";

export function MissingPluginButtons({ plugins, warnings, onSelectTrack }: MissingPluginButtonsProps)
{
  const { t } = useTranslation("plugins");
  const { manager } = plugins.services;
  const snapshot = usePluginManagerSnapshot(manager);
  const pluginIds = [...new Set(warnings.map((warning) => warning.pluginId ?? ""))];
  const tracks = [...new Set(warnings.map((warning) => warning.track))];

  return (
    <>
      {pluginIds.map((id) => {
        const row = snapshot.rows.find((entry) => entry.id === id);

        if (row?.status === "disabled") {
          return (
            <Button key={id} className="h-5 px-2 text-[11px]" data-testid={`missing-plugin-enable-${id}`} size="sm" variant="outline" onClick={() => void manager.setEnabled(id, true)}>
              {t("missing.enable", { name: row.name === "" ? id : row.name })}
            </Button>
          );
        }

        return (
          <Button key={id} className="h-5 px-2 text-[11px]" data-testid={`missing-plugin-locate-${id}`} size="sm" variant="outline" onClick={plugins.openPage}>
            {t("missing.locate")}
          </Button>
        );
      })}
      {onSelectTrack !== undefined
        && tracks.map((track) => (
          <Button key={track} className="h-5 px-2 text-[11px]" data-testid={`missing-plugin-replace-${track}`} size="sm" variant="ghost" onClick={() => onSelectTrack(track)}>
            {t("missing.replace")} · {track}
          </Button>
        ))}
    </>
  );
}
