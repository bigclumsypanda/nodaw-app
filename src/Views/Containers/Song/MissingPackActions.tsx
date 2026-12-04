import { useTranslation } from "react-i18next";

import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import { Button } from "@/Views/Components/Ui/button";
import type { MissingPackActionsProps } from "@/Views/Models/Song/Interfaces/MissingPackActionsProps";
import { useContent } from "@/Views/Providers/Content/content-context";

export function MissingPackActions({ warnings }: MissingPackActionsProps)
{
  const { t } = useTranslation("content");
  const { packs, index, preference, downloads, download, setEnabled } = useContent();
  const packIds = [...new Set(warnings.filter((warning) => warning.reason === "missing-pack").map((warning) => InstalledSoundId.packId(warning.requested)).filter((id): id is string => id !== null))];

  return packIds.map((id) => {
    const installed = packs.find((pack) => pack.id === id);
    const indexed = index?.packs.find((pack) => pack.id === id);

    if (installed !== undefined && preference.disabled.includes(id)) {
      return (
        <Button key={id} className="h-5 px-2 text-[11px]" data-testid={`missing-pack-enable-${id}`} size="sm" variant="outline" onClick={() => void setEnabled(id, true)}>
          {t("missing.enable", { name: installed.name })}
        </Button>
      );
    }

    if (installed !== undefined || indexed === undefined) {
      return null;
    }

    return (
      <Button key={id} className="h-5 px-2 text-[11px]" data-testid={`missing-pack-install-${id}`} disabled={downloads.has(id)} size="sm" variant="outline" onClick={() => void download([id])}>
        {downloads.has(id) ? t("missing.installing", { name: indexed.name }) : t("missing.install", { name: indexed.name })}
      </Button>
    );
  });
}
