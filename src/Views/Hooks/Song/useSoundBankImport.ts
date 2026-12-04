import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { DxBankImporter } from "@/Application/Audio/Models/DxBankImporter";
import { MAX_PROJECT_SOUNDS } from "@/Application/Projects/Config/ProjectAssetConfig";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { SoundBankImportInput } from "./Interfaces/SoundBankImportInput";

export function useSoundBankImport(input: SoundBankImportInput): (() => void) | null
{
  const { soundBanks, projectFiles, onNote, onImported } = input;
  const { t } = useTranslation("home");

  const importBank = useCallback((): void => {
    void soundBanks?.pickSoundBank().then((picked) => {
      if (picked === null) {
        return;
      }

      const imported = DxBankImporter.sounds(picked.name, Base64Bytes.decode(picked.base64));

      if (!imported.ok) {
        onNote(t("bootstrap.soundBankFailed", { message: imported.error }));

        return;
      }

      const existing = projectFiles.assets.soundTexts();
      const added = imported.sounds.filter((sound) => !existing.has(sound.name)).length;

      if (existing.size + added > MAX_PROJECT_SOUNDS) {
        onNote(t("bootstrap.soundBankFailed", { message: `the project would hold more than ${MAX_PROJECT_SOUNDS} sounds` }));

        return;
      }

      for (const sound of imported.sounds) {
        projectFiles.assets.setSound(sound.name, sound.text);
      }

      onImported();
      onNote(t("bootstrap.soundBankImported", { count: imported.sounds.length, bank: picked.name, first: imported.sounds[0]?.name ?? "" }));

      if (projectFiles.canonicalPath() !== null) {
        void projectFiles.saveProject().catch(() => undefined);
      }
    }).catch((error: unknown) => onNote(t("bootstrap.soundBankFailed", { message: error instanceof Error ? error.message : String(error) })));
  }, [onImported, onNote, projectFiles, soundBanks, t]);

  return soundBanks === undefined ? null : importBank;
}
