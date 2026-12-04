import { HardDrive } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Checkbox } from "@/Views/Components/Ui/checkbox";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { StudioSetupInstallBarProps } from "@/Views/Models/Content/Interfaces/StudioSetupInstallBarProps";

export function StudioSetupInstallBar({ totals, freeBytes, terms, accepted, onAcceptedChange, answered, onInstall, onSkip }: StudioSetupInstallBarProps)
{
  const { t } = useTranslation("content");
  const tooBig = freeBytes !== null && totals.installedBytes + totals.downloadBytes > freeBytes;
  const blocked = totals.count === 0 || tooBig || (terms.length > 0 && !accepted);

  return (
    <div className="sticky bottom-0 z-10 -mb-2 flex flex-col gap-3 rounded-xl border bg-background/95 px-5 py-3.5 shadow-lg backdrop-blur" data-testid="studio-setup-bar">
      {terms.length > 0 && (
        <label className="flex items-start gap-2.5 text-sm" htmlFor="studio-setup-terms">
          <Checkbox checked={accepted} className="mt-0.5" data-testid="studio-setup-terms" id="studio-setup-terms" onCheckedChange={(state) => onAcceptedChange(state === true)} />
          <span>{t("studioSetup.acceptTerms", { names: terms.map((item) => item.name).join(", ") })}</span>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="font-medium" data-testid="studio-setup-totals">
            {t("studioSetup.totals", { count: totals.count, download: ByteSizeLabel.format(totals.downloadBytes), installed: ByteSizeLabel.format(totals.installedBytes) })}
          </p>
          {freeBytes !== null && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <HardDrive aria-hidden="true" className="size-3.5" />
              {t("studioSetup.free", { size: ByteSizeLabel.format(freeBytes) })}
            </p>
          )}
          {tooBig && <p className="text-xs text-destructive" role="alert">{t("studioSetup.tooBig")}</p>}
        </div>
        {!answered && <Button data-testid="studio-setup-skip" variant="ghost" onClick={onSkip}>{t("studioSetup.skip")}</Button>}
        <Button data-testid="studio-setup-install" disabled={blocked} onClick={onInstall}>
          {t("studioSetup.install")}
        </Button>
      </div>
    </div>
  );
}
