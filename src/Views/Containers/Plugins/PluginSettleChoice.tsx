import { Hourglass } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { PluginSettleSetting } from "@/Application/Ports/Interfaces/PluginSettleSetting";
import { PluginChoiceRow } from "@/Views/Components/Plugins/PluginChoiceRow";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { PLUGIN_CHOICE_ON_CLASS } from "@/Views/Models/Plugins/Config/PluginChoiceStyles";
import { PLUGIN_SETTLE_CHOICES } from "@/Views/Models/Plugins/Config/PluginSettleChoices";
import type { PluginRowProps } from "@/Views/Models/Plugins/Interfaces/PluginRowProps";

export function PluginSettleChoice({ row, manager }: PluginRowProps)
{
  const { t } = useTranslation("plugins");
  const name = row.name === "" ? row.id : row.name;
  const choices = PLUGIN_SETTLE_CHOICES.includes(row.settle) ? PLUGIN_SETTLE_CHOICES : [...PLUGIN_SETTLE_CHOICES, row.settle];

  const label = (choice: PluginSettleSetting | "auto"): string => {
    if (typeof choice !== "number") {
      return t(`list.wait.${choice}`);
    }

    return choice < 60 || choice % 60 !== 0 ? t("list.wait.seconds", { count: choice }) : t("list.wait.minutes", { count: choice / 60 });
  };

  const choose = (value: string): void => {
    const chosen = choices.find((choice) => String(choice) === value);

    if (chosen !== undefined) {
      void manager.setSettle(row.id, chosen);
    }
  };

  return (
    <PluginChoiceRow icon={Hourglass} label={t("list.wait.label")}>
      <ToggleGroup aria-label={t("list.wait.aria", { name })} data-testid={`plugin-settle-${row.id}`} size="sm" type="single" value={String(row.settle)} variant="outline" onValueChange={choose}>
        {choices.map((choice) => (
          <ToggleGroupItem key={String(choice)} className={`px-3 ${PLUGIN_CHOICE_ON_CLASS}`} data-testid={`plugin-settle-${row.id}-${String(choice)}`} value={String(choice)}>
            {label(choice)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </PluginChoiceRow>
  );
}
