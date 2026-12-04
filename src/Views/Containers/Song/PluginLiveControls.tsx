import { AppWindow, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/Views/Components/Ui/alert";
import { Button } from "@/Views/Components/Ui/button";
import { usePluginNode } from "@/Views/Hooks/Plugins/usePluginNode";
import type { PluginLiveControlsProps } from "@/Views/Models/Song/Interfaces/PluginLiveControlsProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function PluginLiveControls({ services, target, name, pluginId, busy, run }: PluginLiveControlsProps)
{
  const { t } = useTranslation("plugins");
  const { editorOpen, telemetry } = usePluginNode(services, target);
  const { locked } = useEditLock();
  const [floating, setFloating] = useState<boolean | null>(null);

  const toggleEditor = (): void => {
    if (editorOpen) {
      run(() => services.editors.closeEditor(target));

      return;
    }

    run(async () => setFloating(await services.editors.openEditor(target, `${target.track} — ${name}`)));
  };

  return (
    <div className="flex flex-col gap-2">
      {telemetry?.crashed === true && (
        <Alert data-testid="sound-drawer-plugin-crashed" variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            <span>{t("track.crashed")}</span>
            <Button size="sm" variant="outline" onClick={() => run(() => services.host.reloadPlugin(pluginId ?? telemetry.pluginId))}>
              <RotateCcw aria-hidden className="size-4" />
              {t("track.reload")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button data-testid="sound-drawer-plugin-editor" disabled={busy || (locked && !editorOpen)} size="sm" variant="outline" onClick={toggleEditor}>
          <AppWindow aria-hidden className="size-4" />
          {editorOpen ? t("track.closeEditor") : t("track.openEditor")}
        </Button>
        {telemetry !== null && !telemetry.crashed && (
          <span className="text-xs text-muted-foreground tabular-nums" data-testid="sound-drawer-plugin-cpu">
            {t("track.cpu", { cpu: Math.round(telemetry.cpuPercent), misses: telemetry.misses })}
          </span>
        )}
      </div>
      {editorOpen && (
        <p className="text-xs text-muted-foreground">
          {floating === false ? t("track.editorEmbedded") : t("track.editorFloating")} {t("track.editorHint")}
        </p>
      )}
    </div>
  );
}
