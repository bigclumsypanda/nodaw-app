import { useCallback, useEffect, useSyncExternalStore } from "react";

import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

export function usePluginSoundSummary(reference: string | null): string | null
{
  const services = usePlugins()?.services ?? null;

  const subscribe = useCallback((listener: () => void) => {
    if (services === null) {
      return () => undefined;
    }

    const stops = [services.summaries.subscribe(listener), services.parameters.subscribe(listener)];

    return () => stops.forEach((stop) => stop());
  }, [services]);

  const summary = useSyncExternalStore(subscribe, () => (services === null || reference === null ? null : services.summaries.get(reference)));

  useEffect(() => {
    if (services !== null && reference !== null) {
      services.summaries.request(reference);
    }
  });

  return summary;
}
