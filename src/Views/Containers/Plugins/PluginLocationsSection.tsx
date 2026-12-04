import { FolderSearch } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import type { PluginSectionProps } from "@/Views/Models/Plugins/Interfaces/PluginSectionProps";

export function PluginLocationsSection({ manager, snapshot }: PluginSectionProps)
{
  const { t } = useTranslation("plugins");
  const { scan } = snapshot;
  const scanning = scan !== null;
  let scanLine = "";

  if (scan !== null) {
    scanLine = scan.total === 0 ? t("locations.scanningStart") : t("locations.scanning", { done: scan.done, total: scan.total });
  }

  return (
    <PageSection
      actions={
        <div className="flex gap-1.5">
          <Button data-testid="plugins-rescan" disabled={scanning} size="sm" variant="ghost" onClick={() => void manager.refresh()}>
            {t("locations.rescan")}
          </Button>
          <Button data-testid="plugins-add-folder" disabled={scanning} size="sm" variant="outline" onClick={() => void manager.addFolder()}>
            {t("locations.add")}
          </Button>
        </div>
      }
      description={t("locations.description")}
      icon={FolderSearch}
      testId="plugins-locations"
      title={t("locations.title")}
    >
      <ul className="flex flex-col divide-y rounded-lg border text-sm">
        {snapshot.locations.map((location) => (
          <li key={location.path} className="flex items-center gap-3 px-3 py-2">
            <Badge variant="outline">{t("locations.standard")}</Badge>
            <span className={location.exists ? "truncate" : "truncate text-muted-foreground"} title={location.path}>{location.path}</span>
            {!location.exists && <span className="text-muted-foreground">{t("locations.missing")}</span>}
          </li>
        ))}
        {snapshot.folders.map((folder) => (
          <li key={folder} className="flex items-center gap-3 px-3 py-2" data-testid="plugins-user-folder">
            <Badge variant="secondary">{t("locations.added")}</Badge>
            <span className="truncate" title={folder}>{folder}</span>
            <Button className="ml-auto" disabled={scanning} size="sm" variant="ghost" onClick={() => void manager.removeFolder(folder)}>
              {t("locations.remove")}
            </Button>
          </li>
        ))}
      </ul>
      {scan !== null && (
        <div className="flex flex-col gap-1" data-testid="plugins-scanning">
          <p className="text-xs text-muted-foreground">{scanLine}</p>
          <Progress value={scan.total === 0 ? 0 : (scan.done / scan.total) * 100} />
        </div>
      )}
      {snapshot.error !== null && <p className="text-xs text-destructive" data-testid="plugins-error">{t("locations.error", { error: snapshot.error })}</p>}
    </PageSection>
  );
}
