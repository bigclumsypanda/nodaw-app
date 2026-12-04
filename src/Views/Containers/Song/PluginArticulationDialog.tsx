import { FileUp, ListMusic, Plug, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PluginArticulationEditor } from "@/Application/Plugins/Models/PluginArticulationEditor";
import { ARTICULATION_NAMES } from "@/Domain/Music/Expansion/Config/PlayingTechniques";
import { REABANK_LIMITS } from "@/Domain/Plugins/Config/ReabankLimits";
import type { ReabankBank } from "@/Domain/Plugins/Types/ReabankBank";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import { Button } from "@/Views/Components/Ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/Views/Components/Ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { Switch } from "@/Views/Components/Ui/switch";
import type { PluginArticulationDialogProps } from "@/Views/Models/Song/Interfaces/PluginArticulationDialogProps";
import { ArticulationMapDraft } from "@/Views/Models/Song/Models/ArticulationMapDraft";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { PluginArticulationRow } from "./PluginArticulationRow";

export function PluginArticulationDialog({ editor, track, sound, pluginName }: PluginArticulationDialogProps)
{
  const { t } = useTranslation("plugins");
  const { locked } = useEditLock();
  const [open, setOpen] = useState(false);
  const [map, setMap] = useState<PluginArticulationMap>(sound.articulations ?? ArticulationMapDraft.EMPTY);
  const [banks, setBanks] = useState<readonly ReabankBank[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asDefault, setAsDefault] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const count = Object.keys(sound.articulations?.articulations ?? {}).length;

  const reset = (next: boolean): void => {
    setOpen(next);
    setMap(sound.articulations ?? ArticulationMapDraft.EMPTY);
    setBanks([]);
    setNotice(null);
    setError(null);
    setAsDefault(false);
  };

  const proposed = (built: { readonly map: PluginArticulationMap; readonly unmatched: readonly string[] }): void => {
    const count = Object.keys(built.map.articulations).length;
    const names = built.unmatched.join(", ");

    setMap(built.map);
    setNotice(built.unmatched.length === 0 ? t("articulations.matchedAll", { count }) : t("articulations.unmatched", { count, names }));
  };

  const readPlugin = (): void => {
    setBusy(true);
    setError(null);
    editor.fromPlugin(sound, track).then(proposed).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))).finally(() => setBusy(false));
  };

  const importBank = (selected: File | undefined): void => {
    if (selected === undefined) {
      return;
    }

    selected.slice(0, REABANK_LIMITS.maxBytes).text().then((text) => {
      const found = PluginArticulationEditor.banks(text);

      setBanks(found);
      setError(found.length === 0 ? t("articulations.noBanks") : null);

      if (found.length === 1 && found[0] !== undefined) {
        proposed(PluginArticulationEditor.fromBank(found[0]));
      }
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  };

  const save = (): void => {
    setBusy(true);
    editor.save(sound, map, asDefault).then(() => setOpen(false)).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))).finally(() => setBusy(false));
  };

  const names = Object.keys(map.articulations);

  return (
    <>
      <Button data-testid="plugin-articulations" disabled={locked} size="sm" variant="outline" onClick={() => reset(true)}>
        <ListMusic aria-hidden className="size-4" />
        {count === 0 ? t("articulations.trigger") : t("articulations.triggerCount", { count })}
      </Button>
      <Dialog open={open} onOpenChange={reset}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl" data-testid="plugin-articulations-dialog">
          <DialogHeader>
            <DialogTitle>{t("articulations.dialogTitle", { name: sound.name })}</DialogTitle>
            <DialogDescription>{t("articulations.dialogHint")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Button data-testid="plugin-articulations-read" disabled={busy} size="sm" variant="outline" onClick={readPlugin}>
              <Plug aria-hidden className="size-4" />
              {t("articulations.readPlugin")}
            </Button>
            <Button data-testid="plugin-articulations-import" size="sm" variant="outline" onClick={() => file.current?.click()}>
              <FileUp aria-hidden className="size-4" />
              {t("articulations.importBank")}
            </Button>
            <input ref={file} accept=".reabank,.txt" className="hidden" data-testid="plugin-articulations-file" type="file" onChange={(event) => importBank(event.target.files?.[0])} />
            {banks.length > 1 && (
              <Select
                onValueChange={(index) => {
                  const bank = banks[Number(index)];

                  if (bank !== undefined) {
                    proposed(PluginArticulationEditor.fromBank(bank));
                  }
                }}
              >
                <SelectTrigger aria-label={t("articulations.bank")} className="h-8 w-72 text-xs" data-testid="plugin-articulations-bank" size="sm">
                  <SelectValue placeholder={t("articulations.bankPlaceholder", { count: banks.length })} />
                </SelectTrigger>
                <SelectContent>
                  {banks.map((bank, index) => (
                    <SelectItem key={`${bank.group}/${bank.name}/${index}`} value={String(index)}>{bank.group === "" ? bank.name : `${bank.group} — ${bank.name}`}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Button disabled={names.length >= ARTICULATION_NAMES.length} size="sm" variant="ghost" onClick={() => setMap(ArticulationMapDraft.add(map))}>
              <Plus aria-hidden className="size-4" />
              {t("articulations.add")}
            </Button>
          </div>
          {notice !== null && <p className="text-xs text-muted-foreground" data-testid="plugin-articulations-notice">{notice}</p>}
          {error !== null && <p className="text-xs text-destructive" data-testid="plugin-articulations-error">{error}</p>}
          <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1">
            {names.length === 0 && <p className="text-xs text-muted-foreground">{t("articulations.empty")}</p>}
            {Object.entries(map.articulations).map(([name, articulation]) => (
              <PluginArticulationRow
                key={name}
                articulation={articulation}
                name={name}
                names={ARTICULATION_NAMES.filter((candidate) => candidate === name || !names.includes(candidate))}
                onChange={(next) => setMap(ArticulationMapDraft.change(map, name, () => next))}
                onRemove={() => setMap(ArticulationMapDraft.remove(map, name))}
                onRename={(next) => setMap(ArticulationMapDraft.rename(map, name, next))}
              />
            ))}
          </div>
          {names.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-muted-foreground">{t("articulations.default")}</span>
              <Select value={map.defaultName ?? ""} onValueChange={(name) => setMap(ArticulationMapDraft.setDefault(map, name))}>
                <SelectTrigger aria-label={t("articulations.default")} className="h-7 w-40 text-xs" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {names.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className="flex items-center gap-1.5 text-muted-foreground">
                <Switch checked={asDefault} data-testid="plugin-articulations-default" size="sm" onCheckedChange={setAsDefault} />
                {t("articulations.asDefault", { plugin: pluginName })}
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => reset(false)}>{t("articulations.cancel")}</Button>
            <Button data-testid="plugin-articulations-save" disabled={busy || locked} onClick={save}>{t("articulations.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
