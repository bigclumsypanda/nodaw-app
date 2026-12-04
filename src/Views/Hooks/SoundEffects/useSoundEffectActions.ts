import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { SoundEffectExporter } from "@/Application/SoundEffects/Models/SoundEffectExporter";
import { SoundEffectProjectCopy } from "@/Application/SoundEffects/Models/SoundEffectProjectCopy";
import { SoundEffectSongPlacer } from "@/Application/SoundEffects/Models/SoundEffectSongPlacer";
import { SoundEffectVariants } from "@/Application/SoundEffects/Models/SoundEffectVariants";
import type { SoundEffectActions } from "@/Views/Models/SoundEffects/Interfaces/SoundEffectActions";
import type { SoundEffectActionsInput } from "@/Views/Models/SoundEffects/Interfaces/SoundEffectActionsInput";
import type { SoundEffectView } from "@/Views/Models/SoundEffects/Types/SoundEffectView";

export function useSoundEffectActions({ library, files, analysis, content, onMention, onShowSong, notify }: SoundEffectActionsInput): SoundEffectActions
{
  const { t } = useTranslation("home");

  return useMemo(() => {
    const fail = (key: string, error: unknown): void => notify(t(key, { message: error instanceof Error ? error.message : String(error) }), { tone: "error" });

    const bring = async (view: SoundEffectView): Promise<boolean> => {
      if (view.origin === "library") {
        return SoundEffectProjectCopy.into(view.effect, files.assets, library);
      }

      if (view.origin === "pack" && view.effect.source.kind === "recipe" && !files.assets.soundTexts().has(view.effect.name)) {
        files.assets.setSound(view.effect.name, view.effect.source.recipe);
      }

      return true;
    };

    const addToSong = async (view: SoundEffectView, index: number): Promise<void> => {
      const reference = SoundEffectVariants.references(view.effect)[index];

      if (reference === undefined || !await bring(view)) {
        return;
      }

      const placed = SoundEffectSongPlacer.place(files, { reference, name: view.effect.name });

      if ("track" in placed) {
        notify(t("effects.added", { track: placed.track }), { tone: "success" });
        onShowSong();

        return;
      }

      const known: Readonly<Record<string, string>> = { locked: "effects.addLocked", "no-section": "effects.addNoSection" };
      const key = known[placed.error];

      notify(key === undefined ? t("effects.addFailed", { message: placed.error }) : t(key), { tone: "error" });
    };

    const exportFiles = async (view: SoundEffectView, format: "wav" | "mp3"): Promise<void> => {
      if (analysis === undefined) {
        return;
      }

      const result = await SoundEffectExporter.export(view.effect, { analysis, assets: files.assets, library, content: content(), format });

      notify(result === null ? t("effects.exportCancelled") : t("effects.exportDone", { count: result.files.length, directory: result.directory }));
    };

    const keep = async (view: SoundEffectView): Promise<void> => {
      const { effect } = view;
      let samples: ReadonlyMap<string, Uint8Array> = new Map();

      if (effect.source.kind === "generated") {
        samples = SoundEffectProjectCopy.generated({ name: effect.name, description: effect.description, sounds: SoundEffectVariants.soundNames(effect) }, files.assets)?.samples ?? samples;
      }

      await library.save({ ...effect, createdAt: new Date().toISOString() }, samples);
      notify(t("effects.kept", { name: view.label }), { tone: "success" });
    };

    const remove = async (view: SoundEffectView): Promise<void> => {
      await library.remove(view.effect.name);
      notify(t("effects.deleted", { name: view.label }));
    };

    return {
      addToSong: (view, index) => void addToSong(view, index).catch((error: unknown) => fail("effects.addFailed", error)),
      mention: (view, index) => {
        const reference = SoundEffectVariants.references(view.effect)[index];

        if (reference !== undefined) {
          onMention(reference);
        }
      },
      export: (view, format) => void exportFiles(view, format).catch((error: unknown) => fail("effects.exportFailed", error)),
      keep: (view) => void keep(view).catch((error: unknown) => fail("effects.failed", error)),
      remove: (view) => void remove(view).catch((error: unknown) => fail("effects.failed", error)),
    };
  }, [analysis, content, files, library, notify, onMention, onShowSong, t]);
}
