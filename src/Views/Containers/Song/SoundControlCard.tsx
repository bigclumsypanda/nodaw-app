import { useTranslation } from "react-i18next";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { SoundControlKind } from "@/Views/Models/Song/Models/SoundControlKind";

import { MacroSliderRow, type MacroSliderRowProps } from "./MacroSliderRow";

export function SoundControlCard(props: MacroSliderRowProps)
{
  const { t } = useTranslation("home");
  const kind = SoundControlKind.of(props.label, props.target);
  const Icon = kind.icon;

  const icon = (
    <span aria-hidden={kind.id === null} className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-foreground/75" tabIndex={kind.id === null ? undefined : 0}>
      <Icon aria-hidden="true" className="size-4" />
    </span>
  );

  return (
    <div className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2">
      {kind.id === null && icon}
      {kind.id !== null && (
        <TooltipProvider delayDuration={200}>
          <Tooltip>
            <TooltipTrigger asChild>{icon}</TooltipTrigger>
            <TooltipContent data-testid={`${props.testId}-hint`}>{t(`bootstrap.soundControlHint.${kind.id}`)}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      <div className="min-w-0 flex-1">
        <MacroSliderRow {...props} />
      </div>
    </div>
  );
}
