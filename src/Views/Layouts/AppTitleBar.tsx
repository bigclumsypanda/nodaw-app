import { ChevronDown, FolderOpen, FolderX, Info, PanelRightClose, PanelRightOpen, Redo2, Save, SaveAll, ScrollText, Signpost, Undo2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { Button } from "@/Views/Components/Ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { AppUpdateIndicator } from "@/Views/Containers/App/AppUpdateIndicator";
import { ProjectRecentMenu } from "@/Views/Layouts/ProjectRecentMenu";
import { SongSwitcherMenu } from "@/Views/Layouts/SongSwitcherMenu";
import { ThemeMenu } from "@/Views/Layouts/ThemeMenu";
import { WindowTitleBar } from "@/Views/Layouts/WindowTitleBar";
import { cn } from "@/Views/Lib/Cn/cn";
import { PERSISTENCE_STATUS_TONE } from "@/Views/Models/App/Config/PersistenceStatusTone";
import type { AppTitleBarProps } from "@/Views/Models/App/Interfaces/AppTitleBarProps";
import type { TitleBarMenuControl } from "@/Views/Models/App/Interfaces/TitleBarMenuControl";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useWelcomeTour } from "@/Views/Providers/WelcomeTour/welcome-tour-context";

export function AppTitleBar({ bridge, platform, project, onOpenProject, assistantOpen, onToggleAssistant, onOpenAbout, onOpenErrorLog }: AppTitleBarProps)
{
  const { t } = useTranslation();
  const editLock = useEditLock();
  const tour = useWelcomeTour();
  const assistantLabel = assistantOpen === true ? t("home:shell.hideAssistant") : t("home:shell.showAssistant");
  const [openMenu, setOpenMenu] = useState<"project" | "song" | null>(null);

  const menu = (id: "project" | "song"): TitleBarMenuControl => ({
    open: openMenu === id,
    onOpenChange: (open) =>
      setOpenMenu((current) => {
        if (open) {
          return id;
        }

        return current === id ? null : current;
      }),
  });

  return (
    <WindowTitleBar bridge={bridge} canMaximize className="h-11 bg-sidebar" contentClassName="justify-between gap-3 pr-2 pl-3" platform={platform}>
      <div className="flex min-w-0 items-center gap-2">
        <img alt="" aria-hidden="true" className="size-6 shrink-0 rounded-md" draggable={false} height={24} src="/logo.png" width={24} />
        <span className="shrink-0 text-sm font-semibold tracking-tight">{t("app:name")}</span>
        {project !== null && (
          <>
            <span aria-hidden="true" className="text-muted-foreground/50">/</span>
            <DropdownMenu
              open={openMenu === "project"}
              onOpenChange={(open) => {
                menu("project").onOpenChange(open);

                if (open) {
                  project.onMenuOpen();
                }
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button className="h-8 min-w-0 gap-2 px-2 font-medium" data-testid="project-menu" type="button" variant="ghost" aria-label={t("home:shell.projectMenu")}>
                  <span className="max-w-64 truncate">{project.name}</span>
                  <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuItem onSelect={onOpenProject}>
                  <FolderOpen aria-hidden="true" />
                  {t("home:shell.open")}
                  <DropdownMenuShortcut>Ctrl+O</DropdownMenuShortcut>
                </DropdownMenuItem>
                <ProjectRecentMenu project={project} />
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={project.busy} onSelect={project.onSave}>
                  <Save aria-hidden="true" />
                  {t("home:shell.save")}
                  <DropdownMenuShortcut>Ctrl+S</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={project.busy} onSelect={project.onSaveAs}>
                  <SaveAll aria-hidden="true" />
                  {t("home:shell.saveAs")}
                  <DropdownMenuShortcut>Ctrl+Shift+S</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={project.busy} onSelect={project.onClose}>
                  <FolderX aria-hidden="true" />
                  {t("home:shell.closeProject")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <span aria-hidden="true" className="text-muted-foreground/50">/</span>
            <SongSwitcherMenu busy={project.busy} menu={menu("song")} songs={project.songs} />
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" role="status">
              <span aria-hidden="true" className={cn("size-2 rounded-full", PERSISTENCE_STATUS_TONE[project.status])} />
              <span className="max-lg:hidden">{t(`home:bootstrap.persistence.${project.status}`)}</span>
            </span>
            <div className="ml-2 flex shrink-0 items-center gap-0.5">
              <TooltipIconButton disabled={editLock.locked} label={t("home:shell.undo")} shortcut="Ctrl+Z" onClick={project.onUndo}>
                <Undo2 aria-hidden="true" />
              </TooltipIconButton>
              <TooltipIconButton disabled={editLock.locked} label={t("home:shell.redo")} shortcut="Ctrl+Shift+Z" onClick={project.onRedo}>
                <Redo2 aria-hidden="true" />
              </TooltipIconButton>
              <TooltipIconButton disabled={project.busy} label={t("home:shell.save")} shortcut="Ctrl+S" onClick={project.onSave}>
                <Save aria-hidden="true" />
              </TooltipIconButton>
            </div>
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {onToggleAssistant !== undefined && (
          <TooltipIconButton aria-pressed={assistantOpen === true} data-testid="assistant-toggle" label={assistantLabel} onClick={onToggleAssistant}>
            {assistantOpen === true ? <PanelRightClose aria-hidden="true" /> : <PanelRightOpen aria-hidden="true" />}
          </TooltipIconButton>
        )}
        <AppUpdateIndicator browser={bridge} className="mx-1" />
        {tour !== null && (
          <TooltipIconButton data-testid="help-welcome-tour" data-tip-anchor="welcome-tour" label={t("app:help.welcomeTour")} onClick={tour.open}>
            <Signpost aria-hidden="true" />
          </TooltipIconButton>
        )}
        <TooltipIconButton data-testid="help-about" label={t("app:about.button")} onClick={onOpenAbout}>
          <Info aria-hidden="true" />
        </TooltipIconButton>
        <TooltipIconButton data-testid="home-error-log" label={t("app:errorLog.button")} onClick={onOpenErrorLog}>
          <ScrollText aria-hidden="true" />
        </TooltipIconButton>
        <ThemeMenu />
      </div>
    </WindowTitleBar>
  );
}
