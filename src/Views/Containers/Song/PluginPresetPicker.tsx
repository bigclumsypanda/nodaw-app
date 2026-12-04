import { LibraryBig, Loader2, Puzzle } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { InstrumentRecognizer } from "@/Application/Instruments/Models/InstrumentRecognizer";
import { InstrumentIcon } from "@/Views/Components/Instruments/InstrumentIcon";
import type { PluginPresetPickerProps } from "@/Views/Models/Song/Interfaces/PluginPresetPickerProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

const SHOWN = 40;

export function PluginPresetPicker({ track, presets, query }: PluginPresetPickerProps)
{
  const { t } = useTranslation("plugins");
  const { locked } = useEditLock();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const found = useMemo(() => presets.search(query, SHOWN), [presets, query]);
  const library = useMemo(() => presets.searchLibrary(query, SHOWN), [presets, query]);

  const assign = (id: string): void => {
    setBusy(id);
    setError(null);

    presets
      .assign(track, id)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(null));
  };

  const row = (input: { readonly id: string; readonly testId: string; readonly icon: ReactNode; readonly name: string; readonly origin: string; readonly about: string }) => (
    <button
      key={input.id}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-[color,background-color,opacity] hover:bg-accent disabled:pointer-events-none disabled:opacity-60"
      data-testid={input.testId}
      disabled={busy !== null || locked}
      title={input.about}
      type="button"
      onClick={() => assign(input.id)}
    >
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-foreground/75">
        {busy === input.id ? <Loader2 className="size-4 animate-spin" /> : input.icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{input.name}</span>
        <span className="truncate text-xs text-muted-foreground">{busy === input.id ? t("picker.assigning") : input.origin}</span>
      </span>
    </button>
  );

  return (
    <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1" data-testid="sound-drawer-plugin-presets">
      {error !== null && <p className="px-2 text-xs text-destructive">{error}</p>}
      {library.length > 0 && <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">{t("library.pickerTitle")}</p>}
      {library.map((sound) =>
        row({
          id: `plugin-library/${sound.id}`,
          testId: `plugin-library-${sound.id}`,
          icon: <LibraryBig className="size-4 text-primary" />,
          name: sound.name,
          origin: sound.pluginName,
          about: sound.description === "" ? sound.name : sound.description,
        })
      )}
      {library.length > 0 && found.length > 0 && <p className="px-2 pt-2 text-xs font-medium text-muted-foreground">{t("picker.presetsTitle")}</p>}
      {found.map((preset) => {
        const named = InstrumentRecognizer.named({ texts: [preset.name, preset.category ?? "", preset.id] });
        const instrument = named ?? (preset.role === null ? null : InstrumentRecognizer.ofRole(preset.role));

        return row({
          id: preset.id,
          testId: `plugin-preset-${preset.id}`,
          icon: instrument === null ? <Puzzle className="size-4" /> : <InstrumentIcon instrument={instrument} />,
          name: preset.name,
          origin: [preset.id.split("/")[1], preset.category].filter((part) => part !== undefined && part !== null).join(" · "),
          about: preset.description ?? preset.id,
        });
      })}
      {found.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t("picker.none")}</p>}
      <p className="px-2 pt-2 text-xs text-muted-foreground">{t("picker.hint")}</p>
    </div>
  );
}
