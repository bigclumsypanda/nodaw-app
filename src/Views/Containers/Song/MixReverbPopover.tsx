import { Waves } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import type { MixReverbPopoverProps } from "@/Views/Models/Song/Interfaces/MixReverbPopoverProps";

import { MixReverbBusSection } from "./MixReverbBusSection";

export function MixReverbPopover({ space, room, onSpace, onRoom, roomBusSpace, roomBusRoom, roomBusUsed, onRoomBusSpace, onRoomBusRoom }: MixReverbPopoverProps)
{
  const { t } = useTranslation("home");
  const label = roomBusUsed ? `${space} + ${roomBusSpace}` : space;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          aria-label={t("bootstrap.mixReverbTrigger", { space: label })}
          className="min-w-0 flex-1 justify-start gap-1.5 px-2"
          data-testid="mix-reverb-trigger"
          size="sm"
          title={t("bootstrap.mixReverbTrigger", { space: label })}
          variant="outline"
        >
          <Waves aria-hidden="true" />
          <span className="truncate font-mono text-[11px]">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-3 text-xs" side="top">
        <MixReverbBusSection room={room} space={space} testId="mix-reverb" title={t("bootstrap.mixReverbTail")} onRoom={onRoom} onSpace={onSpace} />
        <MixReverbBusSection room={roomBusRoom} space={roomBusSpace} testId="mix-room-bus" title={t("bootstrap.mixReverbRoomBus")} onRoom={onRoomBusRoom} onSpace={onRoomBusSpace} />
        <span className="text-[11px] text-muted-foreground">{t("bootstrap.mixReverbRoomHint")}</span>
      </PopoverContent>
    </Popover>
  );
}
