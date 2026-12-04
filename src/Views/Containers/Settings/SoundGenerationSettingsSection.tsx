import { AudioWaveform } from "lucide-react";
import { useContext } from "react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { SettingRow } from "@/Views/Components/App/SettingRow";
import { Switch } from "@/Views/Components/Ui/switch";
import { ContentContext } from "@/Views/Providers/Content/content-context";

export function SoundGenerationSettingsSection()
{
  const { t } = useTranslation("settings");
  const content = useContext(ContentContext);

  if (content === null || !content.catalog.obtainable("sfx-generator")) {
    return null;
  }

  const generator = content.catalog.model("sfx-generator");
  const on = generator !== null && content.preference.soundGeneration;

  const status = generator === null ? t("soundGeneration.missing") : t("soundGeneration.installed", { name: generator.model.name, version: generator.model.version });

  return (
    <PageSection description={t("soundGeneration.description")} icon={AudioWaveform} title={t("soundGeneration.title")}>
      <SettingRow
        description={<span data-testid="settings-sound-generation-status">{status}</span>}
        extra={generator?.model.attribution !== undefined && <p className="text-sm font-medium">{generator.model.attribution}</p>}
        label={t("soundGeneration.switch")}
      >
        <Switch
          aria-label={t("soundGeneration.switch")}
          checked={on}
          data-testid="settings-sound-generation"
          disabled={generator === null}
          onCheckedChange={(checked) => void content.setSoundGeneration(checked)}
        />
      </SettingRow>
    </PageSection>
  );
}
