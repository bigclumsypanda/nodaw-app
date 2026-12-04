import { Speaker } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/Views/Components/Ui/collapsible";
import { useGear } from "@/Views/Providers/Gear/gear-context";

export function GearLibrarySection()
{
  const { t } = useTranslation("plugins");
  const gear = useGear();
  const snapshot = useSyncExternalStore((listener) => gear?.library.subscribe(listener) ?? (() => undefined), () => gear?.library.snapshot() ?? null);

  if (gear === null || snapshot === null) {
    return null;
  }

  const { library } = gear;
  const amps = snapshot.items.filter((item) => item.kind === "amp").length;
  const cabs = snapshot.items.length - amps;

  return (
    <PageSection
      actions={
        <div className="flex gap-1.5">
          <Button data-testid="gear-rescan" disabled={snapshot.scanning} size="sm" variant="ghost" onClick={() => void library.refresh()}>
            {t("gear.rescan")}
          </Button>
          <Button data-testid="gear-add-folder" disabled={snapshot.scanning} size="sm" variant="outline" onClick={() => void library.pickFolder()}>
            {t("gear.add")}
          </Button>
        </div>
      }
      description={t("gear.description")}
      icon={Speaker}
      testId="gear-library"
      title={t("gear.title")}
    >
      <ul className="flex flex-col divide-y rounded-lg border text-sm">
        {snapshot.defaultFolder !== "" && (
          <li className="flex items-center gap-3 px-3 py-2">
            <Badge variant="outline">{t("gear.default")}</Badge>
            <span className="truncate" title={snapshot.defaultFolder}>{snapshot.defaultFolder}</span>
          </li>
        )}
        {snapshot.folders.map((folder) => (
          <li key={folder} className="flex items-center gap-3 px-3 py-2" data-testid="gear-user-folder">
            <Badge variant="secondary">{t("gear.added")}</Badge>
            <span className="truncate" title={folder}>{folder}</span>
            <Button className="ml-auto" disabled={snapshot.scanning} size="sm" variant="ghost" onClick={() => void library.removeFolder(folder)}>
              {t("gear.remove")}
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground" data-testid="gear-counts">
        {snapshot.scanning ? t("gear.scanning") : t("gear.counts", { amps, cabs })}
      </p>
      {snapshot.refused.length > 0 && (
        <Collapsible className="text-xs" data-testid="gear-refused">
          <CollapsibleTrigger className="text-muted-foreground hover:text-foreground">{t("gear.refused", { count: snapshot.refused.length })}</CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-1 flex flex-col gap-0.5">
              {snapshot.refused.map((entry) => (
                <li key={entry.path} className="truncate" title={entry.path}>
                  {entry.path.split(/[\\/]/u).at(-1)}: {entry.reason}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
      {snapshot.error !== null && <p className="text-xs text-destructive">{t("gear.error", { error: snapshot.error })}</p>}
    </PageSection>
  );
}
