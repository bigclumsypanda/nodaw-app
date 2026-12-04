import { SONG_ROLE_TONE_INDEX, SONG_ROLE_TONES } from "../Config/SongRoleColors";
import type { SongRoleTone } from "../Types/SongRoleTone";

export class SongRolePalette
{
  static tone(role: string): SongRoleTone
  {
    const known = Object.hasOwn(SONG_ROLE_TONE_INDEX, role) ? SONG_ROLE_TONE_INDEX[role] : undefined;
    const index = known ?? SongRolePalette.hash(role);

    return SONG_ROLE_TONES[index] ?? SONG_ROLE_TONES[2] ?? { solid: "bg-chart-3", block: "", note: "text-foreground/60" };
  }

  private static hash(role: string): number
  {
    let hash = 0;

    for (const character of role) {
      hash = (hash + (character.codePointAt(0) ?? 0)) % SONG_ROLE_TONES.length;
    }

    return hash;
  }
}
