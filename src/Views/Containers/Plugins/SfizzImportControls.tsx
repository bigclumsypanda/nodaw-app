import { FileAudio, FolderOpen } from "lucide-react";
import { useCallback, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { SFIZZ_DOWNLOAD_URL } from "@/Application/Plugins/Config/SfizzConfig";
import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import type { SfizzImportControlsProps } from "@/Views/Models/Plugins/Interfaces/SfizzImportControlsProps";

export function SfizzImportControls({ sfizz, installed, browser }: SfizzImportControlsProps)
{
  const { t } = useTranslation("plugins");
  const state = useSyncExternalStore(useCallback((listener: () => void) => sfizz.subscribe(listener), [sfizz]), () => sfizz.snapshot());
  const [result, setResult] = useState<{ readonly count: number; readonly notes: readonly string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async (kind: "folder" | "file"): Promise<void> => {
    setError(null);

    const source = await sfizz.pick(kind);

    if (source === null) {
      return;
    }

    const added = await sfizz.add(source, "picked");

    setResult({ count: added.saved.length, notes: added.notes });
  };

  const start = (kind: "folder" | "file"): void => {
    add(kind).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  };

  if (!installed) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="plugins-library-sfz-missing">
        {t("librarySection.sfz.missing")}{" "}
        <Button className="h-auto p-0 text-xs" variant="link" onClick={() => void browser.openExternalUrl(SFIZZ_DOWNLOAD_URL).catch(() => undefined)}>
          {t("librarySection.sfz.get")}
        </Button>
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-testid="plugins-library-sfz">
      <div className="flex flex-wrap items-center gap-2">
        <Button data-testid="plugins-library-sfz-folder" disabled={state.running} size="sm" variant="outline" onClick={() => start("folder")}>
          <FolderOpen aria-hidden className="size-3.5" />
          {t("librarySection.sfz.folder")}
        </Button>
        <Button data-testid="plugins-library-sfz-file" disabled={state.running} size="sm" variant="ghost" onClick={() => start("file")}>
          <FileAudio aria-hidden className="size-3.5" />
          {t("librarySection.sfz.file")}
        </Button>
        <span className="text-xs text-muted-foreground">{t("librarySection.sfz.hint")}</span>
      </div>
      {state.running && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="plugins-library-sfz-progress">
          <span className="shrink-0 tabular-nums">{t("librarySection.sfz.measuring", { done: state.done, total: state.total })}</span>
          <Progress aria-label={t("librarySection.sfz.measuringLabel")} value={state.total > 0 ? (state.done / state.total) * 100 : 0} />
        </div>
      )}
      {result !== null && !state.running && (
        <div className="flex flex-col gap-0.5 text-xs" data-testid="plugins-library-sfz-result">
          <span>{t("librarySection.sfz.added", { count: result.count })}</span>
          {result.notes.map((note) => <span key={note} className="text-muted-foreground">{note}</span>)}
        </div>
      )}
      {error !== null && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
