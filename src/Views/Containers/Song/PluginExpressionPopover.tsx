import { Activity } from "lucide-react";
import { useCallback, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { PluginExpressionControlRules } from "@/Domain/Project/Models/PluginExpressionControlRules";
import { Button } from "@/Views/Components/Ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/Views/Components/Ui/field";
import { Input } from "@/Views/Components/Ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { Switch } from "@/Views/Components/Ui/switch";
import type { PluginExpressionPopoverProps } from "@/Views/Models/Song/Interfaces/PluginExpressionPopoverProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function PluginExpressionPopover({ editor, reference }: PluginExpressionPopoverProps)
{
  const { t } = useTranslation("plugins");
  const { locked } = useEditLock();
  const current = useSyncExternalStore(useCallback((listener: () => void) => editor.subscribe(listener), [editor]), () => editor.current(reference));
  const [open, setOpen] = useState(false);
  const [cc, setCc] = useState(String(current.cc));
  const [fine, setFine] = useState(current.fine);
  const [error, setError] = useState<string | null>(null);

  const reset = (next: boolean): void => {
    setOpen(next);
    setCc(String(current.cc));
    setFine(current.fine);
    setError(null);
  };

  const save = (): void => {
    try {
      editor.set(reference, { cc: Number(cc), fine });
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <Popover open={open} onOpenChange={reset}>
      <PopoverTrigger asChild>
        <Button data-testid="plugin-expression" disabled={locked} size="sm" variant="outline">
          <Activity aria-hidden className="size-4" />
          {current.fine ? t("expression.triggerFine", { cc: current.cc, lsb: current.cc + PluginExpressionControlRules.LSB_OFFSET }) : t("expression.trigger", { cc: current.cc })}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 text-xs">
        <Field>
          <FieldLabel htmlFor="plugin-expression-cc">{t("expression.cc")}</FieldLabel>
          <Input
            data-testid="plugin-expression-cc"
            id="plugin-expression-cc"
            inputMode="numeric"
            max={PluginExpressionControlRules.MAX_CC}
            min={1}
            type="number"
            value={cc}
            onChange={(event) => setCc(event.target.value)}
          />
          <FieldDescription>{t("expression.ccHint")}</FieldDescription>
        </Field>
        <Field>
          <div className="flex items-center gap-2">
            <Switch checked={fine} data-testid="plugin-expression-fine" id="plugin-expression-fine" onCheckedChange={setFine} />
            <FieldLabel htmlFor="plugin-expression-fine">{t("expression.fine")}</FieldLabel>
          </div>
          <FieldDescription>{t("expression.fineHint")}</FieldDescription>
        </Field>
        {error !== null && <FieldError data-testid="plugin-expression-error">{error}</FieldError>}
        <Button className="self-end" data-testid="plugin-expression-save" size="sm" onClick={save}>
          {t("expression.save")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
