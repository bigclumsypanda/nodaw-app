import { Shapes } from "lucide-react";
import { useTranslation } from "react-i18next";

import { INSTRUMENT_KINDS } from "@/Application/Plugins/Config/InstrumentKindsConfig";
import { InstrumentKindIcon } from "@/Views/Components/Plugins/InstrumentKindIcon";
import { PluginChoiceRow } from "@/Views/Components/Plugins/PluginChoiceRow";
import { Button } from "@/Views/Components/Ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import { TOGGLE_CHIP_CLASS } from "@/Views/Models/Instruments/Config/InstrumentChipStyles";
import type { PluginRowProps } from "@/Views/Models/Plugins/Interfaces/PluginRowProps";

export function PluginKindChoice({ row, manager }: PluginRowProps)
{
  const { t } = useTranslation("plugins");
  const name = row.name === "" ? row.id : row.name;
  const disabled = row.quality.disabledKinds;
  const on = INSTRUMENT_KINDS.filter((kind) => !disabled.includes(kind));
  const aside = disabled.length === 0 ? t("list.uses.summaryAll") : t("list.uses.summaryOff", { count: disabled.length });

  const choose = (values: string[]): void => {
    const changed = INSTRUMENT_KINDS.find((kind) => values.includes(kind) !== on.includes(kind));

    if (changed !== undefined) {
      void manager.setKindOn(row.id, changed, values.includes(changed));
    }
  };

  return (
    <PluginChoiceRow aside={aside} icon={Shapes} label={t("list.uses.label")}>
      <div className="flex flex-wrap items-center gap-1.5">
        <ToggleGroup
          aria-label={t("list.uses.aria", { name })}
          className="flex-wrap"
          data-testid={`plugin-kinds-${row.id}`}
          size="sm"
          spacing={1.5}
          type="multiple"
          value={on}
          variant="outline"
          onValueChange={choose}
        >
          {INSTRUMENT_KINDS.map((kind) => {
            const label = t(`instrumentKind.${kind}`);
            const enabled = on.includes(kind);

            return (
              <ToggleGroupItem
                key={kind}
                className={cn(TOGGLE_CHIP_CLASS, "line-through decoration-muted-foreground/50 data-[state=on]:no-underline")}
                data-testid={`plugin-kind-${row.id}-${kind}`}
                title={t(enabled ? "list.uses.kindOn" : "list.uses.kindOff", { kind: label })}
                value={kind}
              >
                <InstrumentKindIcon className="size-3.5" kind={kind} />
                {label}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
        {disabled.length > 0 && (
          <Button className="h-7 px-2" data-testid={`plugin-kinds-all-${row.id}`} size="sm" variant="link" onClick={() => void manager.setDisabledKinds(row.id, [])}>
            {t("list.uses.allOn")}
          </Button>
        )}
      </div>
    </PluginChoiceRow>
  );
}
