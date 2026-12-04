import type { AudioToolCommand } from "./AudioToolCommand";

export type SongShortcutAction =
  | { readonly kind: "togglePlay" }
  | { readonly kind: "toggleLoop" }
  | { readonly kind: "jump"; readonly direction: -1 | 1 }
  | { readonly kind: "toggleMute" }
  | { readonly kind: "toggleSolo" }
  | { readonly kind: "clearSelection" }
  | { readonly kind: "deleteClip" }
  | { readonly kind: "audio"; readonly command: AudioToolCommand };
