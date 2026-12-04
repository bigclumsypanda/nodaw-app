import { Tag } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/Views/Components/Ui/field";
import { Input } from "@/Views/Components/Ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { Textarea } from "@/Views/Components/Ui/textarea";
import type { PluginSoundNamePopoverProps } from "@/Views/Models/Song/Interfaces/PluginSoundNamePopoverProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function PluginSoundNamePopover({ naming, track, target, reference, sound }: PluginSoundNamePopoverProps)
{
  const { t } = useTranslation("plugins");
  const { locked } = useEditLock();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(sound.name);
  const [description, setDescription] = useState(sound.description);
  const [error, setError] = useState<string | null>(null);

  const reset = (next: boolean): void => {
    setOpen(next);
    setName(sound.name);
    setDescription(sound.description);
    setError(null);
  };

  const save = (): void => {
    const outcome = naming.save({ track, target, sound: reference, name: name.trim(), description });

    if (outcome.ok) {
      setOpen(false);

      return;
    }

    setError(outcome.error);
  };

  return (
    <Popover open={open} onOpenChange={reset}>
      <PopoverTrigger asChild>
        <Button data-testid="plugin-sound-name" disabled={locked} size="sm" variant="outline">
          <Tag aria-hidden className="size-4" />
          {sound.description === "" ? t("naming.trigger") : t("naming.edit")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 text-xs">
        <Field>
          <FieldLabel htmlFor="plugin-sound-name-input">{t("naming.name")}</FieldLabel>
          <Input data-testid="plugin-sound-name-input" id="plugin-sound-name-input" value={name} onChange={(event) => setName(event.target.value)} />
          <FieldDescription>{t("naming.nameHint")}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="plugin-sound-description-input">{t("naming.description")}</FieldLabel>
          <Textarea
            data-testid="plugin-sound-description-input"
            id="plugin-sound-description-input"
            maxLength={500}
            placeholder={t("naming.descriptionPlaceholder")}
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <FieldDescription>{t("naming.descriptionHint")}</FieldDescription>
        </Field>
        {error !== null && <FieldError data-testid="plugin-sound-name-error">{error}</FieldError>}
        <Button className="self-end" data-testid="plugin-sound-name-save" size="sm" onClick={save}>
          {t("naming.save")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
