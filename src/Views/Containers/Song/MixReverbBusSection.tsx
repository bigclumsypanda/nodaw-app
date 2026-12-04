import { useTranslation } from "react-i18next";

import { MASTER_ROOM_RANGE } from "@/Application/Audio/Config/DefaultMixChainConfig";
import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { MIX_DRAWER_REVERB_SPACES, MIX_DRAWER_ROOM_STEP } from "@/Views/Models/Song/Config/MixDrawerConfig";
import type { MixReverbBusSectionProps } from "@/Views/Models/Song/Interfaces/MixReverbBusSectionProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function MixReverbBusSection({ title, testId, space, room, onSpace, onRoom }: MixReverbBusSectionProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();

  return (
    <section className="flex flex-col gap-2" data-testid={testId}>
      <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</span>
      <Select disabled={locked} value={space} onValueChange={(value) => onSpace(MIX_DRAWER_REVERB_SPACES.find((candidate) => candidate === value) ?? space)}>
        <SelectTrigger aria-label={t("bootstrap.mixReverbSpaceOf", { bus: title })} className="w-full" data-testid={`${testId}-space`} size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MIX_DRAWER_REVERB_SPACES.map((candidate) => (
            <SelectItem key={candidate} value={candidate}>
              {t(`bootstrap.mixReverbSpaces.${candidate}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ValueSlider
        ariaLabel={t("bootstrap.mixReverbDecayOf", { bus: title })}
        disabled={locked}
        format={(value) => value.toFixed(2)}
        label={t("bootstrap.mixReverbDecay")}
        max={MASTER_ROOM_RANGE[1]}
        min={MASTER_ROOM_RANGE[0]}
        step={MIX_DRAWER_ROOM_STEP}
        testId={`${testId}-room`}
        value={room}
        onCommit={onRoom}
      />
    </section>
  );
}
