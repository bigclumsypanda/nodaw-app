import { Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PlaybackQuality } from "@/Application/Audio/Interfaces/PlaybackQuality";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { AudioDeviceInfo } from "@/Application/Ports/Interfaces/AudioDeviceInfo";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import { AUDIO_BUFFER_SIZES, DEFAULT_AUDIO_PREFERENCE, LIGHT_MIN_BUFFER_FRAMES, PLAYBACK_QUALITIES } from "@/Application/Preferences/Config/AudioPreferenceConfig";
import type { AudioPreference } from "@/Application/Preferences/Interfaces/AudioPreference";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import { PageSection } from "@/Views/Components/App/PageSection";
import { SettingRow } from "@/Views/Components/App/SettingRow";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";

import { RenderAheadSettings } from "./RenderAheadSettings";

export interface AudioSettingsSectionProps
{
  readonly bridge: NativeBridge;
  readonly preferences: PreferencesService;
  readonly session?: PlaybackSession;
}

const DEFAULT_DEVICE_VALUE = "default";

export function AudioSettingsSection({ bridge, preferences, session }: AudioSettingsSectionProps)
{
  const { t } = useTranslation("settings");
  const [settings, setSettings] = useState<AudioPreference>(DEFAULT_AUDIO_PREFERENCE);
  const [devices, setDevices] = useState<readonly AudioDeviceInfo[]>([]);

  useEffect(() => {
    let cancelled = false;

    void preferences.getAudio().then((stored) => {
      if (cancelled) {
        return;
      }

      setSettings(stored);
      void bridge.playbackSetBuffer(stored.bufferFrames);
      void bridge.playbackSetDevice(stored.deviceId);
    });

    void bridge.playbackListDevices().then((list) => {
      if (!cancelled) {
        setDevices(list);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [bridge, preferences]);

  const apply = (next: AudioPreference): void => {
    setSettings(next);
    void preferences.setAudio(next);
    void bridge.playbackSetBuffer(next.bufferFrames);
    void bridge.playbackSetDevice(next.deviceId);
  };

  const applyQuality = (quality: PlaybackQuality): void => {
    const raises = quality === "light" && settings.bufferFrames < LIGHT_MIN_BUFFER_FRAMES;
    const restored = quality !== "light" && settings.bufferBeforeLight !== undefined ? settings.bufferBeforeLight : settings.bufferFrames;
    const bufferFrames = raises ? LIGHT_MIN_BUFFER_FRAMES : restored;
    const { bufferBeforeLight: _previous, ...rest } = settings;

    apply({ ...rest, bufferFrames, playbackQuality: quality, ...(raises ? { bufferBeforeLight: settings.bufferFrames } : {}) });

    if (session === undefined) {
      void bridge.playbackSetQuality(quality);

      return;
    }

    void session.setQuality(quality);
  };

  return (
    <PageSection description={t("audioDescription")} icon={Volume2} title={t("audioTitle")}>
      <SettingRow description={t("audioDeviceDescription")} label={t("audioDevice")} labelId="settings-audio-device-label">
        <Select
          value={settings.deviceId ?? DEFAULT_DEVICE_VALUE}
          onValueChange={(value) => apply({ ...settings, deviceId: value === DEFAULT_DEVICE_VALUE ? null : value })}
        >
          <SelectTrigger aria-labelledby="settings-audio-device-label" className="w-72" data-testid="settings-audio-device">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_DEVICE_VALUE}>{t("audioDeviceDefault")}</SelectItem>
            {devices.map((device) => (
              <SelectItem key={device.id} value={device.id}>
                {device.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow description={t("audioBufferDescription")} label={t("audioBuffer")} labelId="settings-audio-buffer-label">
        <Select value={String(settings.bufferFrames)} onValueChange={(value) => apply({ ...settings, bufferFrames: Number(value) })}>
          <SelectTrigger aria-labelledby="settings-audio-buffer-label" className="w-72" data-testid="settings-audio-buffer">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AUDIO_BUFFER_SIZES.map((frames) => (
              <SelectItem key={frames} value={String(frames)}>
                {frames}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow description={t("audioQualityDescription")} label={t("audioQuality")} labelId="settings-audio-quality-label" tipTarget="playback-quality">
        <Select value={settings.playbackQuality ?? "high"} onValueChange={(value) => applyQuality(PLAYBACK_QUALITIES.find((quality) => quality === value) ?? "high")}>
          <SelectTrigger aria-labelledby="settings-audio-quality-label" className="w-72" data-testid="settings-audio-quality">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PLAYBACK_QUALITIES.map((quality) => (
              <SelectItem key={quality} value={quality}>
                {t(`audioQualityChoice.${quality}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <RenderAheadSettings
        bridge={bridge}
        mode={settings.renderAhead ?? "auto"}
        session={session}
        onModeChange={(mode) => {
          apply({ ...settings, renderAhead: mode });
          session?.renderAhead.setMode(mode);
        }}
      />
    </PageSection>
  );
}
