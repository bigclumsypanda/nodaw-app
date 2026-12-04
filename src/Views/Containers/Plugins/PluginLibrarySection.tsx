import { Bookmark, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/Views/Components/Ui/alert-dialog";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { useLibrarySounds } from "@/Views/Hooks/Plugins/useLibrarySounds";
import type { PluginLibrarySectionProps } from "@/Views/Models/Plugins/Interfaces/PluginLibrarySectionProps";

import { SfizzImportControls } from "./SfizzImportControls";

export function PluginLibrarySection({ library, sfizz, sfizzInstalled, browser }: PluginLibrarySectionProps)
{
  const { t } = useTranslation("plugins");
  const sounds = useLibrarySounds(library);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const target = sounds.find((sound) => sound.id === removing);

  const remove = (): void => {
    if (removing !== null) {
      library.remove(removing).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
    }

    setRemoving(null);
  };

  return (
    <PageSection description={t("librarySection.description")} icon={Bookmark} testId="plugins-library" title={t("librarySection.title")}>
      <SfizzImportControls browser={browser} installed={sfizzInstalled} sfizz={sfizz} />
      {sounds.length === 0 && <p className="text-xs text-muted-foreground" data-testid="plugins-library-empty">{t("librarySection.empty")}</p>}
      <ul className="flex flex-col divide-y rounded-lg border empty:hidden">
        {sounds.map((sound) => (
          <li key={sound.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm" data-testid={`plugins-library-${sound.id}`}>
            <div className="flex min-w-0 flex-col">
              <span className="flex items-center gap-2">
                <span className="truncate font-medium">{sound.name}</span>
                <span className="truncate text-muted-foreground">{sound.pluginName}</span>
                {sound.articulations !== null && <Badge variant="outline">{t("librarySection.articulations", { count: Object.keys(sound.articulations.articulations).length })}</Badge>}
              </span>
              {sound.description !== "" && <span className="truncate text-xs text-muted-foreground">{sound.description}</span>}
            </div>
            <Button
              aria-label={t("librarySection.remove", { name: sound.name })}
              className="size-7"
              data-testid={`plugins-library-remove-${sound.id}`}
              size="icon"
              variant="ghost"
              onClick={() => setRemoving(sound.id)}
            >
              <Trash2 aria-hidden className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      {error !== null && <p className="text-xs text-destructive">{error}</p>}
      <AlertDialog open={target !== undefined} onOpenChange={(open) => setRemoving(open ? removing : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("librarySection.removeTitle", { name: target?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("librarySection.removeBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("librarySection.cancel")}</AlertDialogCancel>
            <AlertDialogAction data-testid="plugins-library-remove-confirm" onClick={remove}>{t("librarySection.confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageSection>
  );
}
