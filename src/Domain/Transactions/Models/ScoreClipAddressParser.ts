import type { ScoreClipAddress } from "../Types/ScoreCommand";

export class ScoreClipAddressParser
{
  static parse(value: string): ScoreClipAddress | null
  {
    const at = value.indexOf("@");

    if (at <= 0) {
      return null;
    }

    const track = value.slice(0, at);
    const rest = value.slice(at + 1);
    const hash = rest.indexOf("#");
    const slash = rest.indexOf("/");
    let section = rest;
    let occurrence: number | null = null;
    let variant: string | null = null;

    if (hash !== -1) {
      section = rest.slice(0, hash);
      const tail = rest.slice(hash + 1);
      const tailSlash = tail.indexOf("/");

      if (tailSlash === -1) {
        occurrence = Number(tail);
      } else {
        occurrence = Number(tail.slice(0, tailSlash));
        variant = tail.slice(tailSlash + 1);
      }
    } else if (slash !== -1) {
      section = rest.slice(0, slash);
      variant = rest.slice(slash + 1);
    }

    if (track === "" || section === "" || (occurrence !== null && (!Number.isInteger(occurrence) || occurrence < 1)) || variant === "") {
      return null;
    }

    return { track, section, occurrence, variant };
  }

  static format(address: ScoreClipAddress): string
  {
    return `${address.track}@${address.section}${address.occurrence === null ? "" : `#${address.occurrence}`}${address.variant === null ? "" : `/${address.variant}`}`;
  }
}
