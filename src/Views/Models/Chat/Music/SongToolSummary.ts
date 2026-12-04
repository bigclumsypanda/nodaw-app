import { MusicToolPayload } from "./MusicToolPayload";

export class SongToolSummary
{
  static line(data: Record<string, unknown> | null, args: Record<string, unknown> | null): string | null
  {
    const song = MusicToolPayload.record(data?.["song"]);
    const name = MusicToolPayload.text(song?.["name"]);

    switch (MusicToolPayload.text(args?.["action"])) {
      case "list":
        return `Listed ${MusicToolPayload.count(MusicToolPayload.records(data?.["songs"]).length, "song")}`;

      case "create":
        return name === null ? null : `New song “${name}”`;

      case "duplicate":
        return name === null ? null : `Duplicated as “${name}”`;

      case "switch":
        return name === null ? null : `Switched to “${name}”`;

      case "rename":
        return name === null ? null : `Renamed to “${name}”`;

      case "delete":
        return `Deleted song \`${MusicToolPayload.text(data?.["deleted"]) ?? "?"}\``;

      default:
        return null;
    }
  }
}
