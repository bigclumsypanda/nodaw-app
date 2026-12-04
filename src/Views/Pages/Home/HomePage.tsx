import { FolderOpen, History, LifeBuoy, Plus, Signpost } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { Button } from "@/Views/Components/Ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/Views/Components/Ui/empty";
import { Input } from "@/Views/Components/Ui/input";
import type { HomePageProps } from "@/Views/Models/Home/Interfaces/HomePageProps";
import { useWelcomeTour } from "@/Views/Providers/WelcomeTour/welcome-tour-context";

import { HomeStudioRow } from "./HomeStudioRow";
import { RecentProjectCard } from "./RecentProjectCard";

export function HomePage({ recents, summaries, recovery, busy, overview, onNavigate, onCreate, onOpenPicker, onOpenRecent, onRemoveRecent, onRestoreRecovery, onDiscardRecovery }: HomePageProps)
{
  const { t } = useTranslation("home");
  const [name, setName] = useState("");
  const tour = useWelcomeTour();

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onCreate(name.trim());
  };

  return (
    <main className="h-full overflow-auto" data-testid="home-screen">
      <div className="flex w-full flex-col gap-5 px-8 py-7 animate-in fade-in duration-200">
        <header className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t("homePage.title")}</h1>
          <form className="ml-auto flex w-full max-w-md items-center gap-1.5" onSubmit={submit}>
            <Input aria-label={t("bootstrap.projectName")} className="h-9 flex-1" placeholder={t("homePage.namePlaceholder")} value={name} onChange={(event) => setName(event.target.value)} />
            <Button className="h-9" disabled={busy} type="submit">
              <Plus aria-hidden="true" />
              {t("homePage.create")}
            </Button>
          </form>
          <TooltipIconButton disabled={busy} label={t("homePage.open")} variant="outline" className="size-9" onClick={onOpenPicker}>
            <FolderOpen aria-hidden="true" />
          </TooltipIconButton>
          {tour !== null && (
            <TooltipIconButton data-testid="home-tour" label={t("homePage.tour")} className="size-9" onClick={tour.open}>
              <Signpost aria-hidden="true" />
            </TooltipIconButton>
          )}
        </header>
        <HomeStudioRow overview={overview} onNavigate={onNavigate} />
        {recovery.length > 0 && (
          <section aria-labelledby="home-recovery-title" className="rounded-lg border border-warning/40 bg-warning/5">
            <div className="flex items-center gap-2 px-3 pt-2.5 pb-1">
              <LifeBuoy aria-hidden="true" className="size-4 text-warning" />
              <h2 className="text-sm font-semibold" id="home-recovery-title">{t("homePage.recoveryTitle")}</h2>
              <span className="rounded-md bg-warning/15 px-2 text-xs text-warning tabular-nums">{recovery.length}</span>
            </div>
            <ul className="divide-y divide-warning/20 px-3 pb-1">
              {recovery.map(({ meta }) => (
                <li key={meta.projectId} className="flex items-center gap-2 py-1.5 text-sm" data-testid={`recovery-${meta.projectId}`}>
                  <span className="min-w-0 flex-1 truncate font-medium">{meta.projectName}</span>
                  <Button
                    aria-label={t("homePage.restoreProject", { name: meta.projectName })}
                    className="h-7"
                    disabled={busy}
                    size="sm"
                    type="button"
                    variant="outline"
                    onClick={() => onRestoreRecovery(meta.projectId)}
                  >
                    {t("bootstrap.restore")}
                  </Button>
                  <Button
                    aria-label={t("homePage.discardProject", { name: meta.projectName })}
                    className="h-7"
                    disabled={busy}
                    size="sm"
                    type="button"
                    variant="ghost"
                    onClick={() => onDiscardRecovery(meta.projectId)}
                  >
                    {t("bootstrap.discard")}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="home-recents-title" className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <History aria-hidden="true" className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold" id="home-recents-title">{t("bootstrap.recents")}</h2>
            {recents.length > 0 && <span className="rounded-md bg-muted px-2 text-xs text-muted-foreground tabular-nums">{recents.length}</span>}
          </div>
          {recents.length === 0 && (
            <Empty className="rounded-lg border border-dashed py-10">
              <EmptyHeader>
                <EmptyTitle>{t("homePage.recentsEmptyTitle")}</EmptyTitle>
                <EmptyDescription>{t("homePage.recentsEmptyDescription")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {recents.length > 0 && (
            <div className="flex flex-col gap-3">
              {recents.map((recent) => (
                <RecentProjectCard key={recent.documentId} disabled={busy} recent={recent} summary={summaries.get(recent.documentId)} onOpen={onOpenRecent} onRemove={onRemoveRecent} />
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
