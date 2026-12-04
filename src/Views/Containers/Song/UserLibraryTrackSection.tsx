import { FolderSearch, Snowflake } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import type { UserLibraryTrackSectionProps } from "@/Views/Models/Song/Interfaces/UserLibraryTrackSectionProps";
import { useContent } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { DrawerCard } from "./DrawerCard";

export function UserLibraryTrackSection({ track, sound, song, actions }: UserLibraryTrackSectionProps)
{
  const { t } = useTranslation("home");
  const { packs, libraries } = useContent();
  const { locked } = useEditLock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const packId = InstalledSoundId.packId(sound);
  const pack = packs.find((entry) => entry.id === packId);
  const frozen = song.frozen.some((stem) => stem.track === track);
  const missing = pack === undefined || pack.library?.missing === true;

  const run = (work: () => Promise<unknown>): void => {
    setBusy(true);
    setError(null);
    work().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))).finally(() => setBusy(false));
  };

  const locate = (): Promise<unknown> => (pack === undefined ? libraries.pick("folder") : libraries.locate(pack.id));

  return (
    <DrawerCard hint={t("bootstrap.userLibraryHint")} testId="sound-drawer-user-library" title={t("bootstrap.userLibraryTitle")}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{pack?.name ?? packId}</span>
        <Badge variant={missing ? "destructive" : "secondary"}>{missing ? t("bootstrap.userLibraryMissing") : t("bootstrap.userLibraryPresent")}</Badge>
        {frozen && <Badge variant="outline">{t("bootstrap.pluginFrozen")}</Badge>}
      </div>
      {pack?.library !== null && pack?.library !== undefined && <p className="truncate text-xs text-muted-foreground" title={pack.library.path}>{pack.library.path}</p>}
      <div className="flex flex-wrap gap-2">
        {missing && (
          <Button data-testid="user-library-locate" disabled={busy} size="sm" variant="outline" onClick={() => run(locate)}>
            <FolderSearch aria-hidden className="size-4" />
            {pack === undefined ? t("bootstrap.userLibraryAdd") : t("bootstrap.userLibraryLocate")}
          </Button>
        )}
        <Button data-testid="user-library-freeze" disabled={locked || busy || missing} size="sm" variant="outline" onClick={() => run(() => actions.freeze(track))}>
          <Snowflake aria-hidden className="size-4" />
          {frozen ? t("bootstrap.pluginRefreeze") : t("bootstrap.pluginFreeze")}
        </Button>
        {frozen && <Button disabled={locked || busy} size="sm" variant="ghost" onClick={() => actions.unfreeze(track)}>{t("bootstrap.pluginUnfreeze")}</Button>}
      </div>
      {error !== null && <p className="text-xs text-destructive">{error}</p>}
    </DrawerCard>
  );
}
