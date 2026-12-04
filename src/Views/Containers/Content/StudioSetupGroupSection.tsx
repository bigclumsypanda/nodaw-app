import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { Button } from "@/Views/Components/Ui/button";
import { STUDIO_SETUP_GROUP_ICONS } from "@/Views/Models/Content/Config/StudioSetupGroupIcons";
import type { StudioSetupGroupSectionProps } from "@/Views/Models/Content/Interfaces/StudioSetupGroupSectionProps";

import { StudioSetupItemCard } from "./StudioSetupItemCard";

export function StudioSetupGroupSection({ group, items, selected, onToggle, onOpenLicence }: StudioSetupGroupSectionProps)
{
  const { t } = useTranslation("content");

  if (items.length === 0) {
    return null;
  }

  const keys = items.map((item) => item.key);
  const chosen = keys.filter((key) => selected.has(key)).length;
  const all = chosen === keys.length;

  return (
    <PageSection
      actions={
        <>
          <span className="text-sm text-muted-foreground tabular-nums">{t("studioSetup.groupCount", { selected: chosen, count: keys.length })}</span>
          <Button data-testid={`studio-setup-all-${group}`} size="sm" variant="ghost" onClick={() => onToggle(keys, !all)}>
            {all ? t("studioSetup.selectNone") : t("studioSetup.selectAll")}
          </Button>
        </>
      }
      description={t(`studioSetup.groupHint.${group}`)}
      icon={STUDIO_SETUP_GROUP_ICONS[group]}
      testId={`studio-setup-group-${group}`}
      title={t(`studioSetup.group.${group}`)}
    >
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {items.map((item) => (
          <StudioSetupItemCard
            key={item.key}
            checked={selected.has(item.key)}
            item={item}
            onCheckedChange={(checked) => onToggle([item.key], checked)}
            onOpenLicence={onOpenLicence}
          />
        ))}
      </ul>
    </PageSection>
  );
}
