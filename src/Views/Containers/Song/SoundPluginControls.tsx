import { Puzzle } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { PluginTrackSectionProps } from "@/Views/Models/Song/Interfaces/PluginTrackSectionProps";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

import { DrawerGroup } from "./DrawerGroup";
import { PluginParametersPanel } from "./PluginParametersPanel";

export function SoundPluginControls({ sound, pluginId, project, actions, target = "sound" }: Pick<PluginTrackSectionProps, "sound" | "pluginId" | "project" | "actions" | "target">)
{
  const { t } = useTranslation("plugins");
  const plugins = usePlugins();
  const installed = pluginId === null ? undefined : actions.installed().get(pluginId);
  const [, slug, soundName] = sound.split("/");
  const saved = project.pluginSounds.find((entry) => entry.slug === slug && entry.name === soundName);

  if (plugins === null || installed === undefined || saved === undefined) {
    return null;
  }

  const name = installed.name === "" ? (pluginId ?? sound) : installed.name;

  return (
    <DrawerGroup
      className="first:border-t-0 first:pt-0"
      hint={t("track.parametersHint")}
      icon={Puzzle}
      testId={target === "sound" ? "sound-plugin-controls" : "sound-plugin-effect-controls"}
      title={target === "sound" ? t("track.controlsTitle", { name }) : t("track.effectControlsTitle", { name })}
    >
      <PluginParametersPanel editor={plugins.services.parameters} revision={JSON.stringify(saved)} sound={sound} />
    </DrawerGroup>
  );
}
