import { SONG_CREDIT_FIELDS, SONG_METADATA_LIMITS } from "@/Domain/Project/Config/SongMetadataConfig";
import { AUDIO_BUFFER_RANGE } from "../Config/AudioPreferenceConfig";
import { MAX_GEAR_FOLDERS } from "../Config/GearPreferenceConfig";
import { INTERFACE_SCALE_RANGE } from "../Config/InterfaceScaleConfig";
import { MCP_SERVER_PORT_RANGE } from "../Config/McpServerPreferenceConfig";
import { SONG_DRAWER_TABS } from "../Config/SongDrawerTabConfig";
import { THEME_MODES } from "../Config/ThemeModes";
import type { AgentNotificationsPreference } from "../Interfaces/AgentNotificationsPreference";
import type { AppUpdatesPreference } from "../Interfaces/AppUpdatesPreference";
import type { AssistantFilesPreference } from "../Interfaces/AssistantFilesPreference";
import type { AssistantPanelPreference } from "../Interfaces/AssistantPanelPreference";
import type { AudioPreference } from "../Interfaces/AudioPreference";
import type { AuthorshipPreference } from "../Interfaces/AuthorshipPreference";
import type { ContentPreference } from "../Interfaces/ContentPreference";
import type { GearPreference } from "../Interfaces/GearPreference";
import type { McpServerPreference } from "../Interfaces/McpServerPreference";
import type { OnboardingPreference } from "../Interfaces/OnboardingPreference";
import type { PluginsPreference } from "../Interfaces/PluginsPreference";
import type { TipsPreference } from "../Interfaces/TipsPreference";
import type { WindowPreference } from "../Interfaces/WindowPreference";
import type { SongDrawerTab } from "../Types/SongDrawerTab";
import type { ThemeMode } from "../Types/ThemeMode";

export class PreferenceValueValidator
{
  static isThemeMode(value: unknown): value is ThemeMode
  {
    return typeof value === "string" && (THEME_MODES as readonly string[]).includes(value);
  }

  static isInterfaceScale(value: unknown): value is number
  {
    return typeof value === "number" && Number.isFinite(value) && value >= INTERFACE_SCALE_RANGE.min && value <= INTERFACE_SCALE_RANGE.max;
  }

  static isWindowPreference(value: unknown): value is WindowPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    return (
      typeof value["width"] === "number"
      && typeof value["height"] === "number"
      && typeof value["maximized"] === "boolean"
    );
  }

  static isMcpServerPreference(value: unknown): value is McpServerPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    const exposure = value["exposure"];
    const port = value["port"];
    const knownExposure = exposure === "loopback" || exposure === "network";

    const disabledTools = value["disabledTools"];
    const validDisabledTools = disabledTools === undefined || (Array.isArray(disabledTools) && disabledTools.every((name) => typeof name === "string"));

    return knownExposure && PreferenceValueValidator.isMcpServerPort(port) && typeof value["autoStart"] === "boolean" && validDisabledTools;
  }

  static isMcpServerPort(value: unknown): value is number
  {
    return typeof value === "number" && Number.isInteger(value) && value >= MCP_SERVER_PORT_RANGE.min && value <= MCP_SERVER_PORT_RANGE.max;
  }

  static isAgentNotificationsPreference(value: unknown): value is AgentNotificationsPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    return (
      typeof value["enabled"] === "boolean"
      && typeof value["sound"] === "boolean"
      && typeof value["system"] === "boolean"
    );
  }

  static isAssistantFilesPreference(value: unknown): value is AssistantFilesPreference
  {
    return PreferenceValueValidator.isPlainRecord(value) && typeof value["enabled"] === "boolean";
  }

  static isOnboardingPreference(value: unknown): value is OnboardingPreference
  {
    return PreferenceValueValidator.isPlainRecord(value) && Number.isInteger(value["welcomeTour"]) && (value["welcomeTour"] as number) >= 0;
  }

  static isTipsPreference(value: unknown): value is TipsPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    const ids = (list: unknown): boolean => Array.isArray(list) && list.every((id) => typeof id === "string");
    const shown = value["shown"];
    const counts = PreferenceValueValidator.isPlainRecord(shown) && Object.values(shown).every((count) => Number.isInteger(count) && (count as number) >= 0);

    return typeof value["enabled"] === "boolean" && ids(value["hidden"]) && ids(value["followed"]) && counts && Number.isInteger(value["turns"]) && (value["turns"] as number) >= 0;
  }

  static isAppUpdatesPreference(value: unknown): value is AppUpdatesPreference
  {
    return PreferenceValueValidator.isPlainRecord(value) && typeof value["automatic"] === "boolean";
  }

  static isAudioPreference(value: unknown): value is AudioPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    const bufferFrames = value["bufferFrames"];
    const deviceId = value["deviceId"];
    const quality = value["playbackQuality"];
    const validQuality = quality === undefined || quality === "high" || quality === "balanced" || quality === "light";
    const renderAhead = value["renderAhead"];
    const validRenderAhead = renderAhead === undefined || renderAhead === "auto" || renderAhead === "always" || renderAhead === "off";

    return (
      validQuality
      && validRenderAhead
      && typeof bufferFrames === "number"
      && Number.isInteger(bufferFrames)
      && bufferFrames >= AUDIO_BUFFER_RANGE.min
      && bufferFrames <= AUDIO_BUFFER_RANGE.max
      && (deviceId === null || typeof deviceId === "string")
    );
  }

  static isContentPreference(value: unknown): value is ContentPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    const packIds = (list: unknown): boolean => Array.isArray(list) && list.every((id) => typeof id === "string" && id.length > 0);

    const hidden = value["hiddenInstruments"] === undefined || packIds(value["hiddenInstruments"]);
    const offers = packIds(value["notOffered"]) && packIds(value["disabled"]) && hidden && typeof value["coreOfferAnswered"] === "boolean";
    const accepted = value["acceptedTerms"];
    const terms = PreferenceValueValidator.isPlainRecord(accepted) && Object.values(accepted).every((time) => typeof time === "string");

    return offers && terms && typeof value["soundGeneration"] === "boolean" && PreferenceValueValidator.isStudioSetup(value["studioSetup"]);
  }

  private static isStudioSetup(value: unknown): boolean
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    const pending = value["pending"];
    const keys = Array.isArray(pending) && pending.every((key) => typeof key === "string" && /^(pack|plugin):./u.test(key));

    return typeof value["answered"] === "boolean" && keys && typeof value["acceptedTerms"] === "boolean";
  }

  static isPluginsPreference(value: unknown): value is PluginsPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    const texts = (list: unknown): boolean => Array.isArray(list) && list.length <= 4_096 && list.every((item) => typeof item === "string" && item.length > 0 && item.length <= 4_096);
    const settle = value["settle"];
    const settings = settle === undefined || (PreferenceValueValidator.isPlainRecord(settle) && Object.keys(settle).length <= 4_096);
    const quality = value["quality"];
    const qualities = quality === undefined || (PreferenceValueValidator.isPlainRecord(quality) && Object.keys(quality).length <= 4_096);

    // A stored `folders` list from older builds is ignored: plugin folders are granted natively.
    return texts(value["disabled"]) && typeof value["noticeAccepted"] === "boolean" && settings && qualities;
  }

  static isGearPreference(value: unknown): value is GearPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value)) {
      return false;
    }

    const folders = value["folders"];

    return Array.isArray(folders) && folders.length <= MAX_GEAR_FOLDERS && folders.every((item) => typeof item === "string" && item.length > 0 && item.length <= 4_096);
  }

  static isAssistantPanelPreference(value: unknown): value is AssistantPanelPreference
  {
    return PreferenceValueValidator.isPlainRecord(value) && typeof value["open"] === "boolean" && typeof value["mcpMode"] === "boolean";
  }

  static isAuthorshipPreference(value: unknown): value is AuthorshipPreference
  {
    if (!PreferenceValueValidator.isPlainRecord(value) || !PreferenceValueValidator.isPlainRecord(value["credits"])) {
      return false;
    }

    return Object.entries(value["credits"]).every(([field, text]) =>
      (SONG_CREDIT_FIELDS as readonly string[]).includes(field)
      && typeof text === "string"
      && text.length <= SONG_METADATA_LIMITS.lineChars
      && [...text].every((character) => (character.codePointAt(0) ?? 0) >= 0x20 && character !== "\u007f")
    );
  }

  static isSongDrawerTab(value: unknown): value is SongDrawerTab
  {
    return typeof value === "string" && (SONG_DRAWER_TABS as readonly string[]).includes(value);
  }

  private static isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>>
  {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
