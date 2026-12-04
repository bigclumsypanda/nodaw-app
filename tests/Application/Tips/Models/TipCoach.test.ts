import { describe, expect, it } from "vitest";

import { DEFAULT_TIPS_PREFERENCE } from "@/Application/Preferences/Config/TipsPreferenceConfig";
import type { TipsPreference } from "@/Application/Preferences/Interfaces/TipsPreference";
import { TIP_PACING } from "@/Application/Tips/Config/TipsConfig";
import type { TipDefinition } from "@/Application/Tips/Interfaces/TipDefinition";
import { TipCoach } from "@/Application/Tips/Models/TipCoach";
import { TipSignalReader } from "@/Application/Tips/Models/TipSignalReader";
import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

const MINUTE = 60_000;
const COMP: FxSlotDef = { kind: "comp", name: null, bypass: false, arg: null, bands: [], flags: [], params: {}, words: {} };
const everywhere = (_tip: TipDefinition, keys: readonly string[]): string => keys[0] ?? "";

function pick(coach: TipCoach, now: number, preference: TipsPreference = DEFAULT_TIPS_PREFERENCE): string | null
{
  const choice = coach.next(now, preference, everywhere);

  return choice === null ? null : `${choice.tip.id}${choice.key === null ? "" : `:${choice.key}`}`;
}

function show(coach: TipCoach, now: number, preference: TipsPreference = DEFAULT_TIPS_PREFERENCE): string | null
{
  const choice = coach.next(now, preference, everywhere);

  if (choice !== null) {
    coach.opened(choice.tip.id);
    coach.closed(now);
  }

  return choice === null ? null : choice.tip.id;
}

describe("TipCoach", () => {
  it("points at the first track the assistant reached, keeps the export tip behind the track tips and paces the session", () => {
    const coach = new TipCoach(0);

    coach.signal({ kind: "sound", track: "bass" }, 0);
    coach.signal({ kind: "sound", track: "keys" }, 0);
    coach.signal({ kind: "turnFinished", edited: true }, 0);

    expect(pick(coach, 0)).toBe("trackSound:bass");
    expect(show(coach, 0)).toBe("trackSound");
    expect(pick(coach, TIP_PACING.cooldownMs - 1)).toBeNull();
    expect(show(coach, TIP_PACING.cooldownMs)).toBe("export");

    coach.signal({ kind: "effects", track: "bass" }, TIP_PACING.cooldownMs);
    coach.signal({ kind: "soundEffect" }, TIP_PACING.cooldownMs);
    expect(show(coach, 2 * TIP_PACING.cooldownMs)).toBe("trackEffects");
    expect(pick(coach, 3 * TIP_PACING.cooldownMs)).toBeNull();
  });

  it("raises the chat focus tip when the user selects on the board, ahead of what the assistant did", () => {
    const coach = new TipCoach(0);

    coach.signal({ kind: "sound", track: "bass" }, 0);
    coach.signal({ kind: "focus" }, 0);

    expect(show(coach, 0)).toBe("chatFocus");
    expect(show(coach, TIP_PACING.cooldownMs)).toBe("trackSound");
  });

  it("suggests a lighter playback quality once the CPU meter reads heavy", () => {
    const coach = new TipCoach(0);

    expect(pick(coach, 0)).toBeNull();
    coach.signal({ kind: "heavyLoad" }, 0);

    expect(pick(coach, 0)).toBe("cpuLoad");
  });

  it("leaves out tips turned off, followed or seen often enough, and the switch turns them all off", () => {
    const coach = new TipCoach(0);
    coach.signal({ kind: "sound", track: "bass" }, 0);
    coach.signal({ kind: "effects", track: "bass" }, 0);
    coach.signal({ kind: "soundEffect" }, 0);

    expect(pick(coach, 0, { ...DEFAULT_TIPS_PREFERENCE, enabled: false })).toBeNull();
    expect(pick(coach, 0, { ...DEFAULT_TIPS_PREFERENCE, hidden: ["trackSound"], followed: ["trackEffects"] })).toBe("soundEffects");
    expect(pick(coach, 0, { ...DEFAULT_TIPS_PREFERENCE, shown: { trackSound: 2, trackEffects: 2, soundEffects: 2 } })).toBeNull();
  });

  it("brings the studio tips after enough turns and minutes, and forgets a change the user could have seen long ago", () => {
    const coach = new TipCoach(0);
    const seasoned = { ...DEFAULT_TIPS_PREFERENCE, turns: 3 };

    coach.signal({ kind: "turnFinished", edited: false }, 0);
    expect(pick(coach, MINUTE, seasoned)).toBeNull();
    expect(pick(coach, 10 * MINUTE, { ...DEFAULT_TIPS_PREFERENCE, turns: 1 })).toBeNull();

    coach.signal({ kind: "turnFinished", edited: false }, 10 * MINUTE);
    expect(pick(coach, 10 * MINUTE, seasoned)).toBe("projectInstructions");

    coach.signal({ kind: "sound", track: "bass" }, 11 * MINUTE);
    expect(pick(coach, 11 * MINUTE + TIP_PACING.pendingMs + 1)).toBeNull();

    coach.signal({ kind: "sound", track: "bass" }, 30 * MINUTE);
    coach.returned(30 * MINUTE + 2 * TIP_PACING.pendingMs);
    expect(pick(coach, 30 * MINUTE + 2 * TIP_PACING.pendingMs + 1)).toBe("trackSound:bass");
  });

  it("reads an assistant batch or template as the tracks it gave a sound or effects", () => {
    expect(TipSignalReader.of({
      kind: "commands",
      commands: [
        { kind: "setTrack", track: "bass", sound: "gm/bass" },
        { kind: "setTrack", track: "vox", role: "lead" },
        { kind: "setEffects", target: "bass", slots: [COMP] },
        { kind: "setEffects", target: "bus:drums", slots: [COMP] },
        { kind: "setEffects", target: "keys", slots: [] },
      ],
    })).toEqual([{ kind: "sound", track: "bass" }, { kind: "effects", track: "bass" }]);

    expect(TipSignalReader.of({ kind: "score", text: "track bass sound=gm/bass role=bass\nfx bass = comp thr=-18\nfx master = limit\n" })).toEqual([
      { kind: "sound", track: "bass" },
      { kind: "effects", track: "bass" },
    ]);
  });
});
