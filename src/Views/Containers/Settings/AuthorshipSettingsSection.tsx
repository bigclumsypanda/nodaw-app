import { UserPen } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { DEFAULT_AUTHORSHIP_PREFERENCE } from "@/Application/Preferences/Config/AuthorshipPreferenceConfig";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import { EMPTY_PROJECT_METADATA } from "@/Domain/Project/Config/EmptyMetadataConfig";
import { ALBUM_LEVEL_CREDITS } from "@/Domain/Project/Config/SongMetadataConfig";
import { SongCreditResolver } from "@/Domain/Project/Models/SongCreditResolver";
import { SongMetadataRules } from "@/Domain/Project/Models/SongMetadataRules";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";
import { PageSection } from "@/Views/Components/App/PageSection";
import { SongCreditFields } from "@/Views/Components/Projects/SongCreditFields";

const SAVE_AFTER_MS = 600;

interface AuthorshipSettingsSectionProps
{
  readonly preferences: PreferencesService;
}

export function AuthorshipSettingsSection({ preferences }: AuthorshipSettingsSectionProps)
{
  const { t } = useTranslation("settings");
  const [credits, setCredits] = useState<SongCredits>(DEFAULT_AUTHORSHIP_PREFERENCE.credits);
  const [saved, setSaved] = useState(false);
  const typed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<SongCredits | null>(null);

  useEffect(() => {
    let live = true;

    void preferences.getAuthorship().then((stored) => {
      if (live && !typed.current) {
        setCredits(stored.credits);
      }
    });

    return () => {
      live = false;
    };
  }, [preferences]);

  const flush = useCallback((): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }

    const next = pending.current;

    if (next === null) {
      return;
    }

    pending.current = null;

    try {
      void preferences.setAuthorship({ credits: SongMetadataRules.credits(next) }).then(() => setSaved(true), (error: unknown) => console.warn("[nodaw] failed to keep the authorship", error));
    } catch {
    }
  }, [preferences]);

  useEffect(() => flush, [flush]);

  const change = (next: SongCredits): void => {
    typed.current = true;
    pending.current = next;
    setCredits(next);
    setSaved(false);

    if (timer.current !== null) {
      clearTimeout(timer.current);
    }

    timer.current = setTimeout(flush, SAVE_AFTER_MS);
  };

  const resolved = SongCreditResolver.resolve(EMPTY_PROJECT_METADATA, null, credits);
  const copyright = resolved.copyright === undefined ? null : SongCreditResolver.copyright(resolved.copyright.value, String(new Date().getFullYear()), resolved.artist?.value ?? null);

  return (
    <PageSection
      actions={saved ? <span className="text-sm text-muted-foreground" data-testid="settings-authorship-saved">{t("authorship.saved")}</span> : undefined}
      description={t("authorship.description")}
      icon={UserPen}
      testId="settings-authorship"
      title={t("authorship.title")}
    >
      <p className="text-sm text-muted-foreground">{t("authorship.hint")}</p>
      <div onBlur={flush}>
        <SongCreditFields
          copyrightPreview={copyright}
          disabled={false}
          fields={ALBUM_LEVEL_CREDITS}
          idPrefix="settings-authorship"
          inherited={{}}
          values={credits}
          onChange={(field, value) => change({ ...credits, [field]: value })}
        />
      </div>
    </PageSection>
  );
}
