import { X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Input } from "@/Views/Components/Ui/input";
import { usePluginNode } from "@/Views/Hooks/Plugins/usePluginNode";
import type { PluginCapturePanelProps } from "@/Views/Models/Song/Interfaces/PluginCapturePanelProps";

export function PluginCapturePanel({ services, target, sound, pluginName, macros, onClose }: PluginCapturePanelProps)
{
  const { t } = useTranslation("plugins");
  const { editorOpen } = usePluginNode(services, target);
  const [name, setName] = useState(() => services.capture.suggestName(pluginName));
  const [description, setDescription] = useState("");
  const [saved, setSaved] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opened = useRef(false);

  const fail = (reason: unknown): void => setError(reason instanceof Error ? reason.message : String(reason));

  useEffect(() => {
    if (opened.current || editorOpen) {
      return;
    }

    opened.current = true;
    services.editors.openEditor(target, `${target.track} — ${pluginName}`).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  }, [editorOpen, pluginName, services, target]);

  const save = (event: FormEvent): void => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    services.capture
      .save({ target, sound, pluginName, name, description, macros: macros() })
      .then((entry) => {
        setSaved((previous) => [...previous, entry.name]);
        setName(services.capture.suggestName(pluginName));
        setDescription("");
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };

  return (
    <form className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3 text-sm" data-testid="plugin-capture" onSubmit={save}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{t("capture.title")}</span>
        <Button aria-label={t("capture.done")} className="size-7" data-testid="plugin-capture-done" size="icon" type="button" variant="ghost" onClick={onClose}>
          <X aria-hidden className="size-4" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("capture.hint")}</p>
      <Input aria-label={t("capture.name")} className="h-8" data-testid="plugin-capture-name" maxLength={64} value={name} onChange={(event) => setName(event.target.value)} />
      <Input
        aria-label={t("capture.description")}
        className="h-8"
        data-testid="plugin-capture-description"
        maxLength={500}
        placeholder={t("capture.descriptionPlaceholder")}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <Button className="self-start" data-testid="plugin-capture-save" disabled={busy || name.trim() === ""} size="sm" type="submit">{t("capture.save")}</Button>
      {saved.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-xs" data-testid="plugin-capture-saved">
          <span className="text-muted-foreground">{t("capture.saved", { count: saved.length })}</span>
          {saved.map((entry, index) => <Badge key={`${entry}-${index}`} variant="outline">{entry}</Badge>)}
        </div>
      )}
      {error !== null && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </form>
  );
}
