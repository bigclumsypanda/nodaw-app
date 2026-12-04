import { useCallback, useSyncExternalStore } from "react";

import type { PluginEditorTarget } from "@/Application/Plugins/Interfaces/PluginEditorTarget";
import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";
import { PluginEditorSessions } from "@/Application/Plugins/Models/PluginEditorSessions";
import type { PluginInstanceTelemetry } from "@/Application/Ports/Interfaces/PluginInstanceTelemetry";

export function usePluginNode(services: PluginServices, target: PluginEditorTarget): { readonly editorOpen: boolean; readonly telemetry: PluginInstanceTelemetry | null }
{
  const { editors, telemetry } = services;
  const node = PluginEditorSessions.node(target);
  const editorOpen = useSyncExternalStore(useCallback((listener: () => void) => editors.subscribe(listener), [editors]), () => editors.isOpen(target));
  const live = useSyncExternalStore(useCallback((listener: () => void) => telemetry.subscribe(listener), [telemetry]), () => telemetry.of(node));

  return { editorOpen, telemetry: live };
}
