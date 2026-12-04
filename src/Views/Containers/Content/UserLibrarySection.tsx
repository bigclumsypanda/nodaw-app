import { FilePlus, FolderInput, FolderPlus } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { Button } from "@/Views/Components/Ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/Views/Components/Ui/collapsible";
import { Progress } from "@/Views/Components/Ui/progress";
import type { UserLibrarySectionProps } from "@/Views/Models/Content/Interfaces/UserLibrarySectionProps";
import { useContent } from "@/Views/Providers/Content/content-context";

import { InstalledPackCard } from "./InstalledPackCard";

export function UserLibrarySection({ packs, demo, audition }: UserLibrarySectionProps)
{
  const { t } = useTranslation("content");
  const { libraries } = useContent();
  const state = useSyncExternalStore((listener) => libraries.subscribe(listener), () => libraries.snapshot());
  const importing = state.importing;
  const progress = importing?.progress ?? null;
  const percent = progress !== null && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div data-file-drop="library" data-testid="content-user-libraries">
      <PageSection description={t("libraries.description")} icon={FolderInput} title={t("libraries.title")}>
        <div className="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed bg-muted/30 px-6 py-6 text-center">
          <p className="font-medium">{t("libraries.drop")}</p>
          <p className="text-xs text-muted-foreground">{t("libraries.formats")}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button data-testid="content-add-library-folder" disabled={importing !== null} size="sm" variant="outline" onClick={() => void libraries.pick("folder")}>
              <FolderPlus aria-hidden className="size-3.5" />
              {t("libraries.addFolder")}
            </Button>
            <Button data-testid="content-add-library-file" disabled={importing !== null} size="sm" variant="outline" onClick={() => void libraries.pick("file")}>
              <FilePlus aria-hidden className="size-3.5" />
              {t("libraries.addFile")}
            </Button>
          </div>
        </div>
        {importing !== null && (
          <div className="flex flex-col gap-1.5" data-testid="content-library-importing">
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                {progress === null ? t("libraries.reading", { source: importing.source }) : t("libraries.measuring", { done: progress.done, total: progress.total })}
              </p>
              <Button data-testid="content-library-cancel" size="sm" variant="ghost" onClick={() => void libraries.cancel()}>
                {t("libraries.cancel")}
              </Button>
            </div>
            <Progress aria-label={t("libraries.title")} className="h-1.5" value={percent} />
          </div>
        )}
        {state.last !== null && importing === null && (
          <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 px-4 py-3 text-sm" data-testid="content-library-result">
            <p className="font-medium">{t("libraries.added", { name: state.last.name, count: state.last.instruments })}</p>
            {state.last.notes.length > 0 && (
              <Collapsible>
                <CollapsibleTrigger className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                  {t("libraries.notes", { count: state.last.notes.length })}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto pr-3 text-xs text-muted-foreground">
                    {state.last.notes.map((note) => <li key={note}>{note}</li>)}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            )}
          </div>
        )}
        {state.error !== null && <p className="text-sm text-destructive" data-testid="content-library-error">{state.error}</p>}
        {packs.length === 0 && importing === null && <p className="text-sm text-muted-foreground">{t("libraries.empty")}</p>}
        {packs.map((pack) => <InstalledPackCard key={pack.id} audition={audition} demo={demo} indexed={null} pack={pack} update={null} />)}
      </PageSection>
    </div>
  );
}
