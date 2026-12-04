import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { AvailablePackCard } from "@/Views/Containers/Content/AvailablePackCard";
import { useDemoClip } from "@/Views/Hooks/Content/useDemoClip";
import { useContent } from "@/Views/Providers/Content/content-context";

export function SoundEffectModelStatus({ available, onOpenContent }: { readonly available: boolean; readonly onOpenContent: () => void })
{
  const { t } = useTranslation("home");
  const { catalog, index, setSoundGeneration } = useContent();
  const demo = useDemoClip();
  const installed = catalog.model("sfx-generator") !== null;
  const pack = index?.packs.find((entry) => (entry.models ?? []).some((model) => model.kind === "sfx-generator"));

  if (!available) {
    return <p className="text-sm text-muted-foreground">{t("effects.make.askAssistant")}</p>;
  }

  if (installed) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3" data-testid="sound-effects-model-off">
        <p className="flex-1 text-sm">{t("effects.model.off")}</p>
        <Button size="sm" onClick={() => void setSoundGeneration(true)}>{t("effects.model.turnOn")}</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="sound-effects-model-missing">
      <p className="text-sm">{pack === undefined ? t("effects.model.notIndexed") : t("effects.model.notInstalled")}</p>
      {pack !== undefined && <AvailablePackCard demo={demo} pack={pack} />}
      {pack === undefined && (
        <div>
          <Button size="sm" variant="outline" onClick={onOpenContent}>{t("effects.model.openContent")}</Button>
        </div>
      )}
      <p className="text-sm text-muted-foreground">{t("effects.make.askAssistant")}</p>
    </div>
  );
}
