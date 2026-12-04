import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { RenderAheadUsage } from "@/Application/Ports/Interfaces/RenderAheadPort";
import { RENDER_AHEAD_MODES } from "@/Application/Preferences/Config/AudioPreferenceConfig";
import { SettingRow } from "@/Views/Components/App/SettingRow";
import { Button } from "@/Views/Components/Ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { RenderAheadSettingsProps } from "@/Views/Models/Settings/Interfaces/RenderAheadSettingsProps";

export function RenderAheadSettings({ mode, onModeChange, session, bridge }: RenderAheadSettingsProps)
{
  const { t } = useTranslation("settings");
  const [usage, setUsage] = useState<RenderAheadUsage | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (session?.renderAhead.store.disk.usage() ?? bridge.renderAheadUsage()).then((used) => {
      if (!cancelled) {
        setUsage(used);
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [bridge, session]);

  const clear = (): void => {
    const cleared = session === undefined ? bridge.clearRenderAhead() : session.renderAhead.store.clear();

    void cleared.then(setUsage).catch(() => undefined);
  };

  const size = usage === null ? "" : ByteSizeLabel.format(usage.bytes);
  const usageLabel = usage?.projectBytes == null ? t("renderAheadUsage", { size }) : t("renderAheadUsageShare", { size, project: ByteSizeLabel.format(usage.projectBytes) });

  const extra = usage === null ? undefined : (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="settings-audio-render-ahead-usage">
      <span>{usageLabel}</span>
      <Button className="h-7 px-2" disabled={usage.bytes === 0} size="sm" variant="outline" onClick={clear}>{t("renderAheadClear")}</Button>
    </div>
  );

  return (
    <SettingRow description={t("renderAheadDescription")} extra={extra} label={t("renderAhead")} labelId="settings-audio-render-ahead-label" tipTarget="render-ahead-cache">
      <Select value={mode} onValueChange={(value) => onModeChange(RENDER_AHEAD_MODES.find((candidate) => candidate === value) ?? "auto")}>
        <SelectTrigger aria-labelledby="settings-audio-render-ahead-label" className="w-72" data-testid="settings-audio-render-ahead">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RENDER_AHEAD_MODES.map((choice) => <SelectItem key={choice} value={choice}>{t(`renderAheadChoice.${choice}`)}</SelectItem>)}
        </SelectContent>
      </Select>
    </SettingRow>
  );
}
