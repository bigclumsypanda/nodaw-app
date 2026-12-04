import { LibraryBig } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/Views/Components/Ui/field";
import { Input } from "@/Views/Components/Ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { Textarea } from "@/Views/Components/Ui/textarea";
import type { PluginLibrarySavePopoverProps } from "@/Views/Models/Song/Interfaces/PluginLibrarySavePopoverProps";

export function PluginLibrarySavePopover({ library, sound, pluginName, macros }: PluginLibrarySavePopoverProps)
{
  const { t } = useTranslation("plugins");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(sound.name);
  const [description, setDescription] = useState(sound.description);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = (next: boolean): void => {
    setOpen(next);
    setName(sound.name);
    setDescription(sound.description);
    setError(null);
  };

  const save = (): void => {
    setBusy(true);
    setError(null);

    library
      .save({ sound, pluginName, name, description, macros: macros() })
      .then((entry) => {
        setSaved(entry.name);
        setOpen(false);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false));
  };

  return (
    <Popover open={open} onOpenChange={reset}>
      <PopoverTrigger asChild>
        <Button data-testid="plugin-library-save" size="sm" title={saved === null ? undefined : t("library.saved", { name: saved })} variant="outline">
          <LibraryBig aria-hidden className="size-4" />
          {t("library.trigger")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 text-xs">
        <p className="text-muted-foreground">{t("library.hint")}</p>
        <Field>
          <FieldLabel htmlFor="plugin-library-name">{t("library.name")}</FieldLabel>
          <Input data-testid="plugin-library-name" id="plugin-library-name" maxLength={64} value={name} onChange={(event) => setName(event.target.value)} />
          <FieldDescription>{t("library.nameHint")}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="plugin-library-description">{t("library.description")}</FieldLabel>
          <Textarea data-testid="plugin-library-description" id="plugin-library-description" maxLength={500} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        {error !== null && <FieldError data-testid="plugin-library-error">{error}</FieldError>}
        <Button className="self-end" data-testid="plugin-library-confirm" disabled={busy || name.trim() === ""} size="sm" onClick={save}>
          {t("library.save")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
