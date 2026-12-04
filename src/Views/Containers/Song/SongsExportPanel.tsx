import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Checkbox } from "@/Views/Components/Ui/checkbox";
import { Progress } from "@/Views/Components/Ui/progress";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import { SECTION_HEADING_TEXT } from "@/Views/Models/App/Config/SectionHeadingText";
import { SONGS_EXPORT_CHOICE_CLASS, SONGS_EXPORT_FORMATS, SONGS_EXPORT_LOUDNESS } from "@/Views/Models/Song/Config/SongsExportConfig";
import type { SongsExportPanelProps } from "@/Views/Models/Song/Interfaces/SongsExportPanelProps";
import { SongsExportProgressModel } from "@/Views/Models/Song/Models/SongsExportProgressModel";

import { SongsExportTagSummary } from "./SongsExportTagSummary";

type Format = (typeof SONGS_EXPORT_FORMATS)[number]["id"];
type Loudness = (typeof SONGS_EXPORT_LOUDNESS)[number]["id"];

export function SongsExportPanel({ songs, preselected = null, run, project = null, onClose, onEditAlbum }: SongsExportPanelProps)
{
  const { t } = useTranslation("home");
  const root = useRef<HTMLElement>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(preselected ?? songs.map((song) => song.id)));
  const [format, setFormat] = useState<Format>("mp3");
  const [loudness, setLoudness] = useState<Loudness>("match");
  const { running, step, result, error } = run;

  useEffect(() => {
    root.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, []);

  const toggle = (id: string, checked: boolean): void => {
    setChosen((current) => {
      const next = new Set(current);

      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }

      return next;
    });
  };

  const start = (): void => run.start({ songIds: songs.filter((song) => chosen.has(song.id)).map((song) => song.id), format, loudness });
  const hint = SONGS_EXPORT_LOUDNESS.find((option) => option.id === loudness)?.hint ?? "";
  const written = result === null ? "" : t("songsExport.done", { count: result.files.length, folder: result.folder });
  const message = error ?? (result !== null && result.warnings.length > 0 ? `${written} — ${result.warnings.join("; ")}` : written);

  return (
    <section
      ref={root}
      aria-label={t("songsExport.title")}
      className="@container animate-in rounded-lg border bg-muted/20 p-4 fade-in-0 slide-in-from-top-1 duration-200"
      data-testid="songs-export-panel"
      onKeyDown={(event) => event.key === "Escape" && !running && onClose()}
    >
      <header className="mb-4 flex min-w-0 flex-col gap-0.5">
        <h4 className={cn("text-[11px]", SECTION_HEADING_TEXT)}>{t("songsExport.title")}</h4>
        <p className="text-xs text-muted-foreground">{t("songsExport.description")}</p>
      </header>
      <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ul aria-label={t("songsExport.songs")} className="flex max-h-64 flex-col gap-1.5 overflow-y-auto rounded-md border bg-background/40 p-2">
          {songs.map((song, index) => (
            <li key={song.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                aria-label={song.name}
                checked={chosen.has(song.id)}
                data-testid={`songs-export-song-${song.id}`}
                disabled={running}
                id={`songs-export-${song.id}`}
                onCheckedChange={(checked) => toggle(song.id, checked === true)}
              />
              <label className="min-w-0 flex-1 truncate" htmlFor={`songs-export-${song.id}`}>
                <span className="mr-1.5 text-muted-foreground tabular-nums">{String(index + 1).padStart(2, "0")}</span>
                {song.name}
              </label>
            </li>
          ))}
        </ul>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2">
            <span className="text-xs font-medium text-muted-foreground" id="songs-export-format">{t("songsExport.format")}</span>
            <ToggleGroup
              aria-labelledby="songs-export-format"
              className="justify-self-start"
              disabled={running}
              size="sm"
              type="single"
              value={format}
              variant="outline"
              onValueChange={(value) => value !== "" && setFormat(value as Format)}
            >
              {SONGS_EXPORT_FORMATS.map((option) => (
                <ToggleGroupItem key={option.id} className={SONGS_EXPORT_CHOICE_CLASS} data-testid={`songs-export-format-${option.id}`} value={option.id}>
                  {t(option.label)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span className="text-xs font-medium text-muted-foreground" id="songs-export-loudness">{t("songsExport.loudness")}</span>
            <ToggleGroup
              aria-labelledby="songs-export-loudness"
              className="justify-self-start"
              disabled={running}
              size="sm"
              type="single"
              value={loudness}
              variant="outline"
              onValueChange={(value) => value !== "" && setLoudness(value as Loudness)}
            >
              {SONGS_EXPORT_LOUDNESS.map((option) => (
                <ToggleGroupItem key={option.id} className={SONGS_EXPORT_CHOICE_CLASS} data-testid={`songs-export-loudness-${option.id}`} value={option.id}>
                  {t(option.label)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <p className="col-start-2 text-xs text-muted-foreground">{t(hint)}</p>
          </div>
          {project !== null && onEditAlbum !== undefined && <SongsExportTagSummary disabled={running} project={project} onEdit={onEditAlbum} />}
        </div>
      </div>
      {step !== null && (
        <div className="mt-4 flex flex-col gap-1.5" data-testid="songs-export-progress">
          <Progress aria-label={t("songsExport.progress")} value={SongsExportProgressModel.percent(step)} />
          <span className="truncate text-xs text-muted-foreground">
            {t(SongsExportProgressModel.label(step), { index: step.index + 1, total: step.total, song: step.song })}
          </span>
        </div>
      )}
      <footer className="mt-5 flex min-w-0 items-center gap-3 border-t pt-3">
        <p
          className={cn("min-w-0 flex-1 truncate text-[11px]", error === null ? "text-muted-foreground" : "text-destructive")}
          data-testid={result === null ? undefined : "songs-export-done"}
          role={error === null ? undefined : "alert"}
          title={message === "" ? undefined : message}
        >
          {message}
        </p>
        {running && <Button size="sm" type="button" variant="ghost" onClick={run.cancel}>{t("songsExport.cancel")}</Button>}
        {!running && <Button size="sm" type="button" variant="ghost" onClick={onClose}>{t("songsExport.close")}</Button>}
        <Button data-testid="songs-export-run" disabled={running || chosen.size === 0} size="sm" type="button" onClick={start}>
          <Download aria-hidden="true" />
          {t("songsExport.run", { count: chosen.size })}
        </Button>
      </footer>
    </section>
  );
}
