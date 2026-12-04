import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import { Checkbox } from "@/Views/Components/Ui/checkbox";
import { cn } from "@/Views/Lib/Cn/cn";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { StudioSetupItemCardProps } from "@/Views/Models/Content/Interfaces/StudioSetupItemCardProps";

export function StudioSetupItemCard({ item, checked, onCheckedChange, onOpenLicence }: StudioSetupItemCardProps)
{
  const { t } = useTranslation("content");
  const id = `studio-setup-${item.key.replace(":", "-")}`;
  const licenceUrl = item.licenceUrl;

  return (
    <li
      className={cn("flex min-w-0 items-start gap-3 rounded-lg border p-3.5 transition-colors hover:bg-accent/40", checked && "border-primary/50 bg-primary/5 hover:bg-primary/10")}
      data-testid={id}
    >
      <Checkbox aria-label={item.name} checked={checked} className="mt-0.5" id={id} onCheckedChange={(state) => onCheckedChange(state === true)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label className="flex min-w-0 cursor-pointer flex-wrap items-center gap-2" htmlFor={id}>
          <span className="font-medium">{item.name}</span>
          {item.thirdParty && <Badge title={t(item.kind === "plugin" ? "studioSetup.thirdPartyPlugin" : "studioSetup.thirdPartyModel")} variant="outline">{t("studioSetup.thirdParty")}</Badge>}
          {item.terms !== null && <Badge variant="outline">{t("studioSetup.hasTerms")}</Badge>}
        </label>
        <label className="line-clamp-3 cursor-pointer text-sm text-muted-foreground" htmlFor={id}>{item.summary}</label>
        {item.models.length > 0 && (
          <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground" data-testid={`${id}-models`}>
            {item.models.map((model) => (
              <li key={model.id}>
                <span className="font-medium text-foreground">{model.name}</span>
                {` — ${model.description}`}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {item.author !== null && <span className="min-w-0 truncate" title={item.author}>{t("studioSetup.by", { author: item.author })}</span>}
          {licenceUrl === null && <span>{t("studioSetup.licence", { licence: item.licence })}</span>}
          {licenceUrl !== null && (
            <button className="underline-offset-2 hover:text-foreground hover:underline" type="button" onClick={() => onOpenLicence(licenceUrl)}>
              {t("studioSetup.licence", { licence: item.licence })}
            </button>
          )}
          <span className="tabular-nums">{t("studioSetup.size", { size: ByteSizeLabel.format(item.downloadBytes) })}</span>
        </div>
      </div>
    </li>
  );
}
