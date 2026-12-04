import { ListPlus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { TAKE_CLIP } from "@/Domain/Music/Takes/Config/TakeClipConfig";
import type { TakeSection } from "@/Domain/Music/Takes/Interfaces/TakeSection";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { Button } from "@/Views/Components/Ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { TAKE_USE_IN_SONG } from "@/Views/Models/Files/Config/TakeUseInSongConfig";
import type { WorkspaceTakeServices } from "@/Views/Models/Files/Interfaces/WorkspaceTakeServices";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function TakeUseInSong({ file, sections, takes }: { readonly file: WorkspaceFile; readonly sections: readonly TakeSection[]; readonly takes: WorkspaceTakeServices })
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const [open, setOpen] = useState(false);
  const asIs = sections.length === 0;
  const [stem, setStem] = useState<string>(asIs ? TAKE_CLIP.originalStem : "vocals");
  const [target, setTarget] = useState("");
  const [source, setSource] = useState<string>(TAKE_USE_IN_SONG.whole);
  const [error, setError] = useState<string | null>(null);
  const targets = open ? takes.songSections() : [];
  const stems = asIs ? [TAKE_CLIP.originalStem] : TAKE_USE_IN_SONG.stems;
  const takeBars = sections.reduce((sum, section) => sum + section.bars, 0);

  const choose = (section: string): void => {
    const same = sections.findIndex((candidate) => candidate.name === section);

    setTarget(section);

    if (same !== -1) {
      setSource(String(same));
    }
  };

  const params = (): Readonly<Record<string, string | number>> | null => {
    if (asIs) {
      return { warp: "off" };
    }

    if (source === TAKE_USE_IN_SONG.whole) {
      return { from: 1, bars: Math.min(takeBars, TAKE_USE_IN_SONG.maxBars) };
    }

    const chosen = sections[Number(source)];

    return chosen === undefined ? null : { from: chosen.startBar, bars: chosen.bars };
  };

  const add = (): void => {
    const clip = params();

    if (clip === null || target === "") {
      return;
    }

    const problem = takes.onUseInSong(file, { stem, section: target, params: clip });

    setError(problem);
    setOpen(problem !== null);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError(null);

        if (next) {
          choose(takes.songSections()[0] ?? "");
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button data-testid="take-use-in-song" disabled={locked} size="sm" variant="outline">
          <ListPlus aria-hidden="true" />
          {t("files.take.useInSong")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2.5 text-xs">
        <p className="text-muted-foreground">{t(asIs ? "files.take.useInSongAsIsHint" : "files.take.useInSongHint")}</p>
        {targets.length === 0 && <p className="text-warning">{t("files.take.useInSongNoSections")}</p>}
        <Select value={stem} onValueChange={setStem}>
          <SelectTrigger aria-label={t("files.take.useInSongStem")} className="h-8 w-full" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {stems.map((value) => <SelectItem key={value} value={value}>{t(`files.take.sources.${value}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        {!asIs && (
          <Select value={source} onValueChange={setSource}>
            <SelectTrigger aria-label={t("files.take.useInSongFrom")} className="h-8 w-full" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TAKE_USE_IN_SONG.whole}>{t("files.take.useInSongWhole", { to: takeBars })}</SelectItem>
              {sections.map((section, index) => (
                <SelectItem key={`${section.name}-${section.startBar}`} value={String(index)}>
                  {t("files.take.useInSongSection", { name: section.name, from: section.startBar, to: section.startBar + section.bars - 1 })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select disabled={targets.length === 0} value={target} onValueChange={choose}>
          <SelectTrigger aria-label={t("files.take.useInSongTo")} className="h-8 w-full" size="sm">
            <SelectValue placeholder={t("files.take.useInSongTo")} />
          </SelectTrigger>
          <SelectContent>
            {targets.map((section) => <SelectItem key={section} value={section}>{t("files.take.useInSongTarget", { name: section })}</SelectItem>)}
          </SelectContent>
        </Select>
        {error !== null && <p className="text-warning">{error}</p>}
        <Button data-testid="take-use-in-song-add" disabled={target === ""} size="sm" onClick={add}>
          {t("files.take.useInSongAdd")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
