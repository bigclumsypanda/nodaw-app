import { useEffect, useMemo, useRef } from "react";

import type { GearServices } from "@/Application/Gear/Interfaces/GearServices";
import { GearAssigner } from "@/Application/Gear/Models/GearAssigner";
import { GearLibrary } from "@/Application/Gear/Models/GearLibrary";
import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

export function useGearServices(bridge: NativeBridge, preferences: PreferencesService, files: ProjectFileService, packs: readonly ContentPackSummary[]): GearServices
{
  const packsRef = useRef(packs);

  const services = useMemo(() => {
    const library = new GearLibrary(bridge, preferences, () => packsRef.current.filter((pack) => pack.gear.length > 0));

    return { library, assigner: new GearAssigner(files, (item) => library.bytes(item)) };
  }, [bridge, files, preferences]);

  const started = useRef<GearServices["library"] | null>(null);

  useEffect(() => {
    packsRef.current = packs;

    if (started.current !== services.library) {
      started.current = services.library;
      void services.library.start();
    } else {
      void services.library.refresh();
    }
  }, [packs, services]);

  return services;
}
