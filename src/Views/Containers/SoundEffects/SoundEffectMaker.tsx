import { WandSparkles, X } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { SOUND_EFFECT_GENERATE_SECONDS } from "@/Application/SoundEffects/Config/SoundEffectConfig";
import { SoundEffectGenerator } from "@/Application/SoundEffects/Models/SoundEffectGenerator";
import { PageSection } from "@/Views/Components/App/PageSection";
import { Button } from "@/Views/Components/Ui/button";
import { Input } from "@/Views/Components/Ui/input";
import { Progress } from "@/Views/Components/Ui/progress";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { SOUND_EFFECT_LENGTHS } from "@/Views/Models/SoundEffects/Config/SoundEffectsViewConfig";
import type { SoundEffectMakerProps } from "@/Views/Models/SoundEffects/Interfaces/SoundEffectMakerProps";
import { useContent } from "@/Views/Providers/Content/content-context";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";

import { SoundEffectModelStatus } from "./SoundEffectModelStatus";

export function SoundEffectMaker({ library, generation, taken, onOpenContent }: SoundEffectMakerProps)
{
  const { t } = useTranslation("home");
  const { notify } = useNotifications();
  const { catalog } = useContent();
  const [description, setDescription] = useState("");
  const [seconds, setSeconds] = useState(SOUND_EFFECT_GENERATE_SECONDS);
  const [progress, setProgress] = useState<number | null>(null);
  const ready = generation !== undefined && catalog.soundGenerationOn();
  const busy = progress !== null;

  useEffect(() => {
    if (generation === undefined) {
      return undefined;
    }

    let stop: (() => void) | null = null;
    let gone = false;

    void generation.listenForSoundGenerationProgress((update) => setProgress((current) => (current === null ? null : update.done / Math.max(update.total, 1)))).then((unlisten) => {
      if (gone) {
        unlisten();
      } else {
        stop = unlisten;
      }
    });

    return () => {
      gone = true;
      stop?.();
    };
  }, [generation]);

  if (!catalog.obtainable("sfx-generator")) {
    return null;
  }

  const make = (event: FormEvent): void => {
    event.preventDefault();

    if (!ready || busy || description.trim() === "") {
      return;
    }

    setProgress(0);

    void SoundEffectGenerator.generate({ port: generation, library, description, seconds, taken: taken() })
      .then((effect) => {
        setDescription("");
        notify(t("effects.make.done", { name: effect.name }), { tone: "success" });
      })
      .catch((error: unknown) => notify(t("effects.make.failed", { message: error instanceof Error ? error.message : String(error) }), { tone: "error" }))
      .finally(() => setProgress(null));
  };

  return (
    <PageSection description={t("effects.make.description")} icon={WandSparkles} testId="sound-effects-make" title={t("effects.make.title")}>
      <form className="flex flex-col gap-3" onSubmit={make}>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t("effects.make.label")}
            className="h-9 min-w-64 flex-1"
            data-testid="sound-effects-describe"
            disabled={!ready || busy}
            placeholder={t("effects.make.placeholder")}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <ToggleGroup
            aria-label={t("effects.make.length")}
            disabled={!ready || busy}
            size="sm"
            type="single"
            value={String(seconds)}
            variant="outline"
            onValueChange={(value) => value !== "" && setSeconds(Number(value))}
          >
            {SOUND_EFFECT_LENGTHS.map((length) => (
              <ToggleGroupItem key={length} className="px-2.5 tabular-nums" value={String(length)}>
                {t("effects.make.seconds", { count: length })}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button data-testid="sound-effects-generate" disabled={!ready || busy || description.trim() === ""} type="submit">
            <WandSparkles aria-hidden="true" />
            {t("effects.make.generate")}
          </Button>
        </div>
        {busy && (
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">{t("effects.make.generating")}</span>
            <Progress className="h-1.5 flex-1" value={(progress ?? 0) * 100} />
            <Button size="sm" type="button" variant="ghost" onClick={() => void generation?.cancelSoundGeneration()}>
              <X aria-hidden="true" />
              {t("effects.make.cancel")}
            </Button>
          </div>
        )}
      </form>
      {!ready && <SoundEffectModelStatus available={generation !== undefined} onOpenContent={onOpenContent} />}
    </PageSection>
  );
}
