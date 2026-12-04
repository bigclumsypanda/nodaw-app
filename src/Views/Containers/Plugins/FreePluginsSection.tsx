import { Download, FileArchive, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";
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
import { Button } from "@/Views/Components/Ui/button";
import { useFreePluginInstaller } from "@/Views/Hooks/Plugins/useFreePluginInstaller";
import type { FreePluginsSectionProps } from "@/Views/Models/Plugins/Interfaces/FreePluginsSectionProps";

import { FreePluginRow } from "./FreePluginRow";

export function FreePluginsSection({ installer, browser }: FreePluginsSectionProps)
{
  const { t } = useTranslation("plugins");
  const snapshot = useFreePluginInstaller(installer);
  const [terms, setTerms] = useState<FreePluginEntry | null>(null);
  const warn = (error: unknown): void => console.warn("[nodaw] plugin install", error);
  const fileError = snapshot.errors[FreePluginInstaller.FILE];

  const install = (entry: FreePluginEntry): void => {
    if (entry.terms !== undefined && entry.terms !== null) {
      setTerms(entry);

      return;
    }

    installer.install(entry.id, false).catch(warn);
  };

  const accept = (): void => {
    if (terms !== null) {
      installer.install(terms.id, true).catch(warn);
    }

    setTerms(null);
  };

  const actions = (
    <Button
      data-testid="plugins-free-file"
      disabled={Object.hasOwn(snapshot.running, FreePluginInstaller.FILE)}
      size="sm"
      variant="ghost"
      onClick={() => void installer.installFile().catch(warn)}
    >
      <FileArchive aria-hidden="true" className="size-3.5" />
      {t("install.addFile")}
    </Button>
  );

  return (
    <PageSection actions={actions} description={t("install.description")} icon={Download} testId="plugins-free" title={t("install.title")}>
      {snapshot.entries.length === 0 && <p className="text-xs text-muted-foreground">{t("install.empty")}</p>}
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {snapshot.entries.map((entry) => (
          <FreePluginRow
            key={entry.id}
            entry={entry}
            error={snapshot.errors[entry.id]}
            progress={snapshot.running[entry.id]}
            onCancel={() => void installer.cancel(entry.id).catch(warn)}
            onInstall={() => install(entry)}
            onOpenLicence={() => void browser.openExternalUrl(entry.licenceUrl ?? entry.homepage).catch(warn)}
            onRemove={() => void installer.remove(entry.id).catch(warn)}
          />
        ))}
        {snapshot.files.map((record) => (
          <li key={record.id} className="flex items-center justify-between gap-3 rounded-lg border bg-background/40 p-3.5 text-sm" data-testid={`plugins-free-${record.id}`}>
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{record.name}</span>
              <span className="truncate text-xs text-muted-foreground">{record.files.join(", ")}</span>
              {snapshot.errors[record.id] !== undefined && <span className="text-xs text-destructive" role="alert">{snapshot.errors[record.id]}</span>}
            </div>
            <Button
              aria-label={t("install.remove", { name: record.name })}
              className="size-7"
              size="icon"
              variant="ghost"
              onClick={() =>
                void installer.remove(record.id).catch(warn)}
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      {fileError !== undefined && <p className="text-xs text-destructive" role="alert">{fileError}</p>}
      {snapshot.folder !== "" && <p className="text-xs text-muted-foreground">{t("install.folder", { folder: snapshot.folder })}</p>}
      <AlertDialog open={terms !== null} onOpenChange={(open) => !open && setTerms(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("install.termsTitle", { name: terms?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{terms?.terms}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="ghost" onClick={() => void browser.openExternalUrl(terms?.licenceUrl ?? terms?.homepage ?? "").catch(warn)}>{t("install.readLicence")}</Button>
            <AlertDialogCancel>{t("install.decline")}</AlertDialogCancel>
            <AlertDialogAction data-testid="plugins-free-accept" onClick={accept}>{t("install.accept")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageSection>
  );
}
