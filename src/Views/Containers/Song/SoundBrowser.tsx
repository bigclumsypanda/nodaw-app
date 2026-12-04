import { Play, Search, Square, Upload } from "lucide-react";
import { useContext, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { Button } from "@/Views/Components/Ui/button";
import { Input } from "@/Views/Components/Ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import { SOUND_BROWSER_ALL, SOUND_BROWSER_FITS, SOUND_BROWSER_PLUGINS } from "@/Views/Models/Song/Config/SoundBrowserConfig";
import { SOUND_CHIP_CLASS } from "@/Views/Models/Song/Config/SoundDrawerConfig";
import { SOUND_SWAP_FAMILIES, SOUND_SWAP_SOURCE_FILTERS } from "@/Views/Models/Song/Config/SoundSwapPickerConfig";
import { SOUND_SWAP_SOURCE_DOTS } from "@/Views/Models/Song/Config/SoundSwapSourceStyles";
import type { SoundBrowserProps } from "@/Views/Models/Song/Interfaces/SoundBrowserProps";
import { SoundBrowserModel } from "@/Views/Models/Song/Models/SoundBrowserModel";
import type { SoundBrowserRow } from "@/Views/Models/Song/Types/SoundBrowserRow";
import type { SoundSwapSourceFilter } from "@/Views/Models/Song/Types/SoundSwapSourceFilter";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { PluginPresetPicker } from "./PluginPresetPicker";
import { SoundGlyphIcon } from "./SoundGlyphIcon";
import { SoundPresetList } from "./SoundPresetList";

export function SoundBrowser({ track, score, sound, role, voices, pluginPresets, trial, importBank }: SoundBrowserProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const content = useContext(ContentContext)?.catalog ?? ContentCatalog.EMPTY;
  const [category, setCategory] = useState(SOUND_BROWSER_FITS);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<SoundSwapSourceFilter>("all");
  const words = query.trim().toLowerCase();
  const library = useMemo(() => SoundPresetCatalog.search("", content), [content]);
  const found = useMemo(() => SoundPresetCatalog.search(query, content), [content, query]);
  const byId = useMemo(() => new Map(library.map((preset) => [preset.id, preset])), [library]);
  const categories = useMemo(() => SoundBrowserModel.categories(library, pluginPresets !== null), [library, pluginPresets]);
  const fits = useMemo(() => SoundSwapModel.build({ score, performed: null, track, content }), [content, score, track]);
  const voiceSet = new Set(voices);
  const familyLabel = (family: string): string => (SOUND_SWAP_FAMILIES.has(family) ? t(`bootstrap.soundFamily.${family}`) : family);
  const voiceRows = (): readonly SoundBrowserRow[] => voices.filter((voice) => voice.includes(words)).map((voice) => SoundBrowserModel.voiceRow(voice, t("bootstrap.soundFmTitle")));

  const rows = (): readonly SoundBrowserRow[] => {
    if (category === SOUND_BROWSER_FITS && words === "") {
      return [...fits.similar, ...fits.sameRole].map((option) => SoundBrowserModel.row(option, byId.get(option.id), familyLabel));
    }

    if (category === SOUND_BROWSER_FITS || category === SOUND_BROWSER_ALL) {
      return [...voiceRows(), ...SoundBrowserModel.rows(found, content, familyLabel)];
    }

    const shelf = found.filter((preset) => SoundBrowserModel.shelfOf(preset) === category);

    return [...(category === "synths" ? voiceRows() : []), ...SoundBrowserModel.rows(shelf, content, familyLabel)];
  };

  const listed = category === SOUND_BROWSER_PLUGINS ? [] : rows();
  const shown = source === "all" ? listed : listed.filter((row) => row.source === source);
  const sourceCount = (filter: SoundSwapSourceFilter): number => (filter === "all" ? listed.length : listed.filter((row) => row.source === filter).length);

  const current = SoundSwapModel.describe(score, track, content);
  const plugin = sound.startsWith("plugin/") ? sound.split("/")[1] : undefined;
  let origin = current === null ? "" : (current.pack ?? familyLabel(current.family));

  if (plugin !== undefined) {
    origin = t("bootstrap.soundBrowserPluginOrigin", { plugin });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-tip-target="sound-browser">
      <div className="flex min-w-0 items-center gap-3 rounded-lg border bg-muted/40 p-2.5" data-testid="sound-drawer-current" title={sound}>
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <SoundGlyphIcon className="size-6" glyph={SoundBrowserModel.currentGlyph(sound, role, content)} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-base font-semibold">{sound === "" ? t("bootstrap.boardNoSound") : (current?.name ?? sound)}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {current !== null && plugin === undefined && <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", SOUND_SWAP_SOURCE_DOTS[current.source])} />}
            <span className="truncate">{origin}</span>
          </span>
        </span>
        {trial.available && (
          <Button data-testid="sound-drawer-listen" size="sm" variant={trial.listening ? "default" : "outline"} onClick={trial.toggleListen}>
            {trial.listening ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
            {trial.listening ? t("bootstrap.soundSwapStop") : t("bootstrap.soundSwapListen")}
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        <ToggleGroup
          aria-label={t("bootstrap.soundBrowserCategories")}
          className="-ml-1 flex w-40 shrink-0 flex-col items-stretch overflow-y-auto pl-1"
          data-testid="sound-browser-categories"
          orientation="vertical"
          size="sm"
          spacing={1}
          type="single"
          value={category}
          onValueChange={(next) => next !== "" && setCategory(next)}
        >
          {categories.map((entry) => (
            <ToggleGroupItem
              key={entry.id}
              className="h-8 w-full justify-start gap-2 px-2 text-sm font-normal text-muted-foreground data-[state=on]:bg-primary/10 data-[state=on]:font-medium data-[state=on]:text-primary"
              data-testid={`sound-browser-category-${entry.id}`}
              value={entry.id}
            >
              <SoundGlyphIcon glyph={entry.glyph} />
              <span className="truncate">{t(`bootstrap.soundShelf.${entry.id}`)}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={t("bootstrap.soundDrawerSearch")}
              className="h-9 pl-8 text-sm"
              placeholder={t("bootstrap.soundDrawerSearch")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {category !== SOUND_BROWSER_PLUGINS && (
            <ToggleGroup
              aria-label={t("bootstrap.soundSwapFilter")}
              className="flex-wrap"
              data-testid="sound-browser-sources"
              size="sm"
              spacing={1}
              type="single"
              value={source}
              variant="outline"
              onValueChange={(next) => setSource(SOUND_SWAP_SOURCE_FILTERS.find((filter) => filter === next) ?? "all")}
            >
              {SOUND_SWAP_SOURCE_FILTERS.filter((filter) => filter === "all" || filter === source || sourceCount(filter) > 0).map((filter) => (
                <ToggleGroupItem key={filter} className={SOUND_CHIP_CLASS} data-testid={`sound-browser-source-${filter}`} value={filter}>
                  {filter !== "all" && <span aria-hidden="true" className={cn("size-2 rounded-full", SOUND_SWAP_SOURCE_DOTS[filter])} />}
                  {t(`bootstrap.soundSwapFilterLabel.${filter}`)}
                  <span className="text-muted-foreground tabular-nums">{sourceCount(filter)}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          {category === SOUND_BROWSER_PLUGINS && pluginPresets !== null && <PluginPresetPicker presets={pluginPresets} query={query} track={track} />}
          {category !== SOUND_BROWSER_PLUGINS && (
            <SoundPresetList
              current={sound}
              empty={t("bootstrap.soundDrawerNoPresets")}
              rows={shown}
              testIdOf={(row) => (voiceSet.has(row.id) ? `sound-project-${row.id}` : `sound-preset-${row.id}`)}
              trial={trial}
            />
          )}
          {importBank !== null && category !== SOUND_BROWSER_PLUGINS && (
            <Button className="self-start" data-testid="sound-bank-import" disabled={locked} size="sm" variant="ghost" onClick={importBank}>
              <Upload aria-hidden="true" data-icon="inline-start" />
              {t("bootstrap.soundBankImport")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
