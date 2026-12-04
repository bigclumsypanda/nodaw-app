import { Star } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PluginChoiceRow } from "@/Views/Components/Plugins/PluginChoiceRow";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { PLUGIN_CHOICE_ON_CLASS } from "@/Views/Models/Plugins/Config/PluginChoiceStyles";
import { PLUGIN_RATING_CHOICES } from "@/Views/Models/Plugins/Config/PluginRatingChoices";
import type { PluginRowProps } from "@/Views/Models/Plugins/Interfaces/PluginRowProps";

export function PluginRatingChoice({ row, manager }: PluginRowProps)
{
  const { t } = useTranslation("plugins");
  const name = row.name === "" ? row.id : row.name;

  const choose = (value: string): void => {
    const chosen = PLUGIN_RATING_CHOICES.find((choice) => choice.value === value);

    void manager.setQuality(row.id, chosen?.value ?? "none");
  };

  return (
    <PluginChoiceRow icon={Star} label={t("list.rating.label")}>
      <ToggleGroup
        aria-label={t("list.rating.aria", { name })}
        data-testid={`plugin-rating-${row.id}`}
        size="sm"
        type="single"
        value={row.quality.rating ?? "none"}
        variant="outline"
        onValueChange={choose}
      >
        {PLUGIN_RATING_CHOICES.map((choice) => (
          <ToggleGroupItem key={choice.value} className={`gap-1.5 px-3 ${PLUGIN_CHOICE_ON_CLASS}`} data-testid={`plugin-rating-${row.id}-${choice.value}`} value={choice.value}>
            {choice.stars > 0 && (
              <span aria-hidden="true" className="flex">
                {Array.from({ length: choice.stars }, (_, at) => <Star key={at} className="size-3 fill-current" />)}
              </span>
            )}
            {t(`list.rating.${choice.value}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </PluginChoiceRow>
  );
}
