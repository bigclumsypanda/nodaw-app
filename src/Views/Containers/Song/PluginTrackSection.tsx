import { Camera, Puzzle, Snowflake } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import type { PluginTrackSectionProps } from "@/Views/Models/Song/Interfaces/PluginTrackSectionProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

import { DrawerCard } from "./DrawerCard";
import { DrawerGroup } from "./DrawerGroup";
import { PluginArticulationDialog } from "./PluginArticulationDialog";
import { PluginCapturePanel } from "./PluginCapturePanel";
import { PluginExpressionPopover } from "./PluginExpressionPopover";
import { PluginLibrarySavePopover } from "./PluginLibrarySavePopover";
import { PluginLiveControls } from "./PluginLiveControls";
import { PluginSoundNamePopover } from "./PluginSoundNamePopover";

export function PluginTrackSection({ track, sound, pluginId, project, song, actions, target = "sound" }: PluginTrackSectionProps)
{
  const { t } = useTranslation("home");
  const plugins = usePlugins();
  const { locked } = useEditLock();
  const [busy, setBusy] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const installed = pluginId === null ? undefined : actions.installed().get(pluginId);
  const lock = project.plugins.find((entry) => entry.id === pluginId);
  const frozen = song.frozen.some((stem) => stem.track === track);
  // CLAP lets a plugin's name, vendor and version be empty.
  const name = [installed?.name, lock?.name, pluginId ?? sound].find((candidate) => candidate !== undefined && candidate !== "") ?? sound;
  const [, slug, soundName] = sound.split("/");
  const saved = project.pluginSounds.find((entry) => entry.slug === slug && entry.name === soundName);
  const macros = (): ReturnType<typeof PluginSoundLibrary.macrosOf> => PluginSoundLibrary.macrosOf(ScoreParser.parse({ text: song.score }), track, target === "chain");
  let status = t("bootstrap.pluginMissing");

  if (installed !== undefined) {
    status = installed.version === "" ? t("bootstrap.pluginInstalled") : t("bootstrap.pluginVersion", { version: installed.version });
  }

  const run = (work: () => Promise<unknown>): void => {
    setBusy(true);
    setError(null);
    work().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))).finally(() => setBusy(false));
  };

  return (
    <DrawerCard
      icon={Puzzle}
      testId={target === "sound" ? "sound-drawer-plugin" : "sound-drawer-plugin-effect"}
      title={target === "sound" ? t("bootstrap.pluginTitle") : t("plugins:track.effectTitle")}
    >
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-base font-semibold">{name}</span>
            <Badge variant={installed === undefined ? "destructive" : "secondary"}>{status}</Badge>
            {frozen && target === "sound" && <Badge variant="outline">{t("bootstrap.pluginFrozen")}</Badge>}
          </div>
          {saved !== undefined && (
            <p className="text-xs text-muted-foreground" data-testid="sound-drawer-plugin-portability">
              {saved.stateSha256 === null ? t("bootstrap.pluginParametersOnlyHint") : t("bootstrap.pluginStateSavedHint")}
            </p>
          )}
        </div>
      </div>
      {plugins !== null && installed !== undefined && <PluginLiveControls busy={busy} name={name} pluginId={installed.id} run={run} services={plugins.services} target={{ track, target }} />}
      {plugins !== null && saved !== undefined && (
        <DrawerGroup testId="sound-drawer-plugin-sound" title={t("bootstrap.pluginGroupSound")}>
          {saved.description !== "" && <p className="text-xs text-muted-foreground" data-testid="plugin-sound-description">{saved.description}</p>}
          <div className="grid grid-cols-2 gap-2 [&>button]:w-full">
            <PluginSoundNamePopover naming={plugins.services.naming} reference={sound} sound={saved} target={target} track={track} />
            {target === "sound" && <PluginArticulationDialog editor={plugins.services.articulations} pluginName={name} sound={saved} track={track} />}
            {target === "sound" && <PluginExpressionPopover editor={plugins.services.expression} reference={sound} />}
          </div>
        </DrawerGroup>
      )}
      {plugins !== null && saved !== undefined && (
        <DrawerGroup hint={t("bootstrap.pluginGroupLibraryHint")} testId="sound-drawer-plugin-library" title={t("bootstrap.pluginGroupLibrary")}>
          <div className="grid grid-cols-2 gap-2 [&>button]:w-full">
            <PluginLibrarySavePopover library={plugins.services.library} macros={macros} pluginName={name} sound={saved} />
            {installed !== undefined && (
              <Button
                data-testid="plugin-capture-start"
                disabled={capturing || locked}
                size="sm"
                title={t("plugins:capture.startHint")}
                variant="outline"
                onClick={() => setCapturing(true)}
              >
                <Camera aria-hidden className="size-4" />
                {t("plugins:capture.start")}
              </Button>
            )}
          </div>
          {capturing && installed !== undefined && (
            <PluginCapturePanel
              macros={macros}
              pluginName={name}
              services={plugins.services}
              sound={saved}
              target={{ track, target }}
              onClose={() => setCapturing(false)}
            />
          )}
        </DrawerGroup>
      )}
      {target === "sound" && (
        <DrawerGroup hint={t("bootstrap.pluginFreezeHint")} testId="sound-drawer-plugin-freeze" title={t("bootstrap.pluginGroupFreeze")}>
          <div className="grid grid-cols-2 gap-2 [&>button]:w-full">
            <Button disabled={locked || busy || installed === undefined} size="sm" variant="outline" onClick={() => run(() => actions.freeze(track))}>
              <Snowflake aria-hidden className="size-4" />
              {frozen ? t("bootstrap.pluginRefreeze") : t("bootstrap.pluginFreeze")}
            </Button>
            {frozen && <Button disabled={locked || busy} size="sm" variant="ghost" onClick={() => actions.unfreeze(track)}>{t("bootstrap.pluginUnfreeze")}</Button>}
          </div>
        </DrawerGroup>
      )}
      {error !== null && <p className="text-xs text-destructive">{error}</p>}
    </DrawerCard>
  );
}
