import type { StudioSetupTargets } from "@/Application/Content/Interfaces/StudioSetupTargets";
import type { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { StudioSetupPreference } from "@/Application/Preferences/Interfaces/StudioSetupPreference";
import { DOWNLOAD_CANCELLED_MESSAGE } from "@/Views/Models/Content/Config/ContentDownloadConfig";

import type { StudioSetupProviderProps } from "../Interfaces/StudioSetupProviderProps";

export class StudioSetupTargetsFactory
{
  static create(input: {
    readonly bridge: StudioSetupProviderProps["bridge"];
    readonly installer: FreePluginInstaller;
    readonly index: () => ContentIndex | null;
    readonly refresh: () => Promise<void>;
    readonly acceptTerms: (id: string) => Promise<void>;
    readonly setStudioSetup: (change: Partial<StudioSetupPreference>) => Promise<void>;
    readonly busyMessage: string;
  }): StudioSetupTargets
  {
    const { bridge, installer } = input;

    return {
      downloadPack: async (id, acceptedTerms) => {
        if (acceptedTerms && input.index()?.packs.find((pack) => pack.id === id)?.acceptance !== undefined) {
          await input.acceptTerms(id);
        }

        try {
          await bridge.download(id, acceptedTerms);
        } catch (error) {
          if (error instanceof Error && error.message === DOWNLOAD_CANCELLED_MESSAGE) {
            return "cancelled";
          }

          throw error;
        }

        await input.refresh();

        return "installed";
      },
      cancelPack: async (id) => {
        await bridge.cancelDownload(id);
      },
      installPlugin: async (id, acceptedTerms) => {
        const outcome = await installer.install(id, acceptedTerms);

        if (outcome === "cancelled") {
          return "cancelled";
        }

        if (outcome !== "done") {
          throw new Error(installer.snapshot().errors[id] ?? input.busyMessage);
        }

        return "installed";
      },
      cancelPlugin: (id) => installer.cancel(id),
      listenForPackProgress: (listener) => bridge.listenForContentProgress(listener),
      listenForPluginProgress: (listener) => bridge.listenForPluginInstallProgress(listener),
      savePending: ({ keys, acceptedTerms }) => input.setStudioSetup({ pending: keys, acceptedTerms }),
    };
  }
}
