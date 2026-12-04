import type { ScoreCommand, ScoreItemError } from "@/Domain/Transactions/Types/ScoreCommand";

export class NotAppliedReport
{
  static items(commands: readonly ScoreCommand[], skipped: readonly ScoreItemError[] | undefined): string[]
  {
    const failed = (skipped ?? []).map((item) => ({ item, command: commands[item.index], track: NotAppliedReport.trackOf(commands[item.index]) }));
    const isHead = (command: ScoreCommand | undefined): boolean => command?.kind === "setTrack" || command?.kind === "setLayer";
    const lostTracks = new Set(failed.filter((entry) => isHead(entry.command)).map((entry) => entry.track));
    const followers = (track: string | null): number => failed.filter((entry) => !isHead(entry.command) && entry.track === track).length;

    return failed
      .filter((entry) => isHead(entry.command) || entry.track === null || !lostTracks.has(entry.track))
      .map(({ item, command, track }) => {
        const line = `${command === undefined ? `item ${item.index}` : NotAppliedReport.label(command)}: ${item.error}`;
        const count = isHead(command) ? followers(track) : 0;

        return count === 0 ? line : `${line.replace(/\.+$/u, "")} (its ${count} clips and controls were left out with it)`;
      });
  }

  static summary(items: readonly string[], left: number, total: number): string
  {
    const listed = items.map((item) => item.replace(/\.+$/u, "")).join("; ");

    return items.length === 0 ? "" : ` · NOT applied ${left} of ${total}: ${listed}. Everything else was applied; fix and resend only these.`;
  }

  private static trackOf(command: ScoreCommand | undefined): string | null
  {
    if (command === undefined) {
      return null;
    }

    if ("address" in command) {
      return command.address.track;
    }

    if ("track" in command && typeof command.track === "string") {
      return command.track;
    }

    return command.kind === "setLayer" ? command.name : null;
  }

  static label(command: ScoreCommand): string
  {
    if ("address" in command) {
      const { track, section, occurrence, variant } = command.address;

      return `clip ${track}@${section}${variant === null ? "" : `/${variant}`}${occurrence === null ? "" : `#${occurrence}`}`;
    }

    switch (command.kind) {
      case "setTrack":
        return `track ${command.track}`;

      case "setLayer":
        return `layer ${command.name}`;

      case "setMacro":
        return `macro ${command.track}.${command.name}`;

      case "setMix":
        return `mix ${command.track}`;

      case "setEffects":
      case "removeEffects":
        return `effects ${command.target}`;

      default:
        return command.kind;
    }
  }
}
