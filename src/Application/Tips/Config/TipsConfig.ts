import type { TipDefinition } from "../Interfaces/TipDefinition";
import type { TipId } from "../Types/TipId";

export const TIPS: readonly TipDefinition[] = [
  { id: "chatFocus", kind: "info", anchor: "chat-focus", maxShows: 2 },
  { id: "cpuLoad", kind: "action", anchor: "cpu-meter", maxShows: 2 },
  { id: "trackSound", kind: "action", anchor: "track-sound", destination: "sound-browser", maxShows: 2 },
  { id: "trackEffects", kind: "action", anchor: "track-effects", destination: "effect-settings", maxShows: 2 },
  { id: "soundEffects", kind: "action", anchor: "nav-effects", destination: "sound-effects-library", maxShows: 2 },
  { id: "export", kind: "info", anchor: "export", maxShows: 2 },
  { id: "projectInstructions", kind: "info", anchor: "nav-agent", destination: "project-instructions", maxShows: 1, after: { turns: 3, minutes: 10 } },
  { id: "projectSkills", kind: "info", anchor: "nav-agent", destination: "project-skills", maxShows: 1, after: { turns: 6, minutes: 20 } },
  { id: "welcomeTour", kind: "info", anchor: "welcome-tour", maxShows: 1, after: { turns: 2, minutes: 5 } },
];

export const TURN_TIPS: readonly TipId[] = ["projectInstructions", "projectSkills", "welcomeTour"];

export const TIP_PACING = Object.freeze({
  tickMs: 500,
  settleMs: 1500,
  cooldownMs: 45_000,
  perSession: 3,
  typingMs: 3000,
  pendingMs: 10 * 60_000,
  destinationWaitMs: 3000,
  highlightMs: 6000,
  fadeMs: 400,
  lookMs: 150,
});
