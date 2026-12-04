import { useTranslation } from "react-i18next";

import { Switch } from "@/Views/Components/Ui/switch";
import { MIX_DRAWER_AUTO_KINDS } from "@/Views/Models/Song/Config/MixDrawerConfig";
import type { MixAutoSectionProps } from "@/Views/Models/Song/Interfaces/MixAutoSectionProps";
import { MixAutoDescription } from "@/Views/Models/Song/Models/MixAutoDescription";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function MixAutoSection({ track, decision, onAuto, onDecision }: MixAutoSectionProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();

  if (decision === null) {
    return null;
  }

  const trackOn = decision.state !== "off";

  return (
    <section className="flex flex-col gap-1" data-testid="mix-auto">
      <span className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("bootstrap.mixAuto")}</span>
        <Switch aria-label={t("bootstrap.mixAutoTrack", { track })} checked={trackOn} data-testid="mix-auto-switch" disabled={locked} size="sm" onCheckedChange={onAuto} />
      </span>
      <span className="text-muted-foreground">{t(`bootstrap.mixAutoStates.${decision.state}`)}</span>
      {trackOn && MIX_DRAWER_AUTO_KINDS.map((kind) => {
        const on = !decision.optedOut.includes(kind);

        return (
          <span key={kind} className="flex items-center justify-between gap-2" data-testid={`mix-auto-row-${kind}`}>
            <span className="min-w-0 truncate">
              <span className="text-muted-foreground">{t(`bootstrap.mixAutoKinds.${kind}`)}:</span>{" "}
              <span className="font-mono">{on ? MixAutoDescription.describe(kind, decision, t) : t("bootstrap.mixAutoKindOff")}</span>
            </span>
            <Switch
              aria-label={t("bootstrap.mixAutoKindSwitch", { kind: t(`bootstrap.mixAutoKinds.${kind}`), track })}
              checked={on}
              data-testid={`mix-auto-${kind}-switch`}
              disabled={locked}
              size="sm"
              onCheckedChange={(checked) => onDecision(kind, checked)}
            />
          </span>
        );
      })}
    </section>
  );
}
