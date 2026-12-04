import { AUDIO_TOOL_KEYS } from "../Config/AudioToolsConfig";
import type { SongShortcutAction } from "../Types/SongShortcutAction";

export class SongShortcutResolver
{
  static resolve(event: KeyboardEvent): SongShortcutAction | null
  {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
      return null;
    }

    const target = event.target;

    if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable=true]") !== null) {
      return null;
    }

    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

    switch (key) {
      case " ":
        return { kind: "togglePlay" };

      case "l":
        return { kind: "toggleLoop" };

      case "ArrowLeft":
        return { kind: "jump", direction: -1 };

      case "ArrowRight":
        return { kind: "jump", direction: 1 };

      case "m":
        return { kind: "toggleMute" };

      case "s":
        return { kind: "toggleSolo" };

      case "Escape":
        return { kind: "clearSelection" };

      case "Delete":
      case "Backspace":
        return { kind: "deleteClip" };

      case "1":
      case "2":
      case "3":
      case "4":
      case "5":
      case "e":
      case "d":
      case "0":
        return { kind: "audio", command: AUDIO_TOOL_KEYS[key] };

      default:
        return null;
    }
  }
}
