import { MousePointerClick, Settings } from "lucide-react";
import { useId, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Popover, PopoverAnchor, PopoverArrow, PopoverContent } from "@/Views/Components/Ui/popover";
import { TIP_LOOKS } from "@/Views/Models/Tips/Config/TipLooksConfig";
import type { TipPopoverProps } from "@/Views/Models/Tips/Interfaces/TipPopoverProps";

export function TipPopover({ choice, anchor, onOk, onHide, onSettings }: TipPopoverProps)
{
  const { t } = useTranslation("onboarding");
  const titleId = useId();
  const bodyId = useId();
  const { icon: Icon, side } = TIP_LOOKS[choice.tip.id];
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor]);
  const key = `tips.items.${choice.tip.id}`;

  return (
    <Popover modal={false} open>
      <PopoverAnchor virtualRef={anchorRef} />
      <PopoverContent
        aria-describedby={bodyId}
        aria-labelledby={titleId}
        align="start"
        className="w-80 p-0"
        collisionPadding={12}
        data-testid={`tip-${choice.tip.id}`}
        data-tip-popover=""
        hideWhenDetached
        side={side}
        sideOffset={10}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={onOk}
        onFocusOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          if (event.target instanceof Node && anchor.contains(event.target)) {
            event.preventDefault();

            return;
          }

          onOk();
        }}
      >
        <PopoverArrow height={6} width={12} />
        <div className="flex items-start gap-3 px-3 pt-3">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-sm leading-snug font-semibold" id={titleId}>{t(`${key}.title`)}</p>
            <p className="text-xs leading-relaxed text-muted-foreground" id={bodyId}>{t(`${key}.body`)}</p>
          </div>
          <Button
            aria-label={t("tips.settings")}
            className="-mt-1 -mr-1 size-7 text-muted-foreground"
            data-testid="tip-settings"
            size="icon"
            title={t("tips.settings")}
            variant="ghost"
            onClick={onSettings}
          >
            <Settings aria-hidden="true" className="size-3.5" />
          </Button>
        </div>
        {choice.tip.kind === "action" && (
          <p className="mx-3 mt-2.5 flex items-center gap-2 rounded-md bg-primary/10 px-2.5 py-1.5 text-xs font-medium text-primary" data-testid="tip-step">
            <MousePointerClick aria-hidden="true" className="size-3.5 shrink-0" />
            {t(`${key}.step`)}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 p-3 pt-2.5">
          <Button className="h-7 px-2 text-xs text-muted-foreground" data-testid="tip-hide" size="sm" variant="ghost" onClick={onHide}>
            {t("tips.hide")}
          </Button>
          <Button className="h-7 px-4 text-xs" data-testid="tip-ok" size="sm" onClick={onOk}>
            {t("tips.ok")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
