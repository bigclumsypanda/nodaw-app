import type { SongPartRef } from "../Types/SongSelection";

export class SongLoopValue
{
  static of(part: SongPartRef): string
  {
    return `${part.section}#${part.occurrence}${part.variant === null ? "" : `/${part.variant}`}`;
  }
}
