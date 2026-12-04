import { FileClock, History } from "lucide-react";
import { useTranslation } from "react-i18next";

import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { PROJECT_MENU_RECENTS } from "@/Views/Models/App/Config/ProjectMenuConfig";
import type { AppTitleBarProject } from "@/Views/Models/App/Interfaces/AppTitleBarProject";

export function ProjectRecentMenu({ project }: { readonly project: AppTitleBarProject })
{
  const { t, i18n } = useTranslation();
  const recents = project.recents.slice(0, PROJECT_MENU_RECENTS);
  const unsaved = [...project.unsaved].sort((left, right) => right.meta.snapshotAt.localeCompare(left.meta.snapshotAt));
  const empty = recents.length === 0 && project.unsaved.length === 0;
  const time = (iso: string): string => new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-testid="project-menu-recent" disabled={project.busy}>
        <History aria-hidden="true" />
        {t("home:shell.recentProjects")}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        {empty && <DropdownMenuItem disabled>{t("home:shell.recentNone")}</DropdownMenuItem>}
        {project.unsaved.length > 0 && (
          <>
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t("home:shell.unsavedWork")}</DropdownMenuLabel>
            {unsaved.map((offer) => (
              <DropdownMenuItem
                key={offer.meta.projectId}
                data-testid={`project-menu-unsaved-${offer.meta.projectId}`}
                onSelect={() => project.onRestore(offer.meta.projectId)}
              >
                <FileClock aria-hidden="true" className="text-warning" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{offer.meta.projectName}</span>
                  <span className="truncate text-xs text-muted-foreground">{time(offer.meta.snapshotAt)}</span>
                </span>
                <span className="text-xs text-primary">{t("home:shell.unsavedRestore")}</span>
              </DropdownMenuItem>
            ))}
          </>
        )}
        {project.unsaved.length > 0 && recents.length > 0 && <DropdownMenuSeparator />}
        {recents.map((recent) => (
          <DropdownMenuItem
            key={recent.documentId}
            data-testid={`project-menu-recent-${recent.documentId}`}
            disabled={recent.isMissing}
            onSelect={() => project.onOpenRecent(recent)}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{recent.title ?? recent.fileName}</span>
              <span className="truncate text-xs text-muted-foreground">{recent.isMissing ? t("home:shell.recentMissing") : recent.fileName}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
