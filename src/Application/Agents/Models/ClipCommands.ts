import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export class ClipCommands
{
  static of(track: string, entry: Record<string, unknown>): ScoreCommand[]
  {
    if (!Array.isArray(entry["clips"])) {
      return [];
    }

    return (entry["clips"] as Array<Record<string, unknown>>).map((clip) => ({
      kind: "setClip",
      address: {
        track,
        section: String(clip["section"]),
        occurrence: typeof clip["occurrence"] === "number" ? clip["occurrence"] : null,
        variant: typeof clip["variant"] === "string" ? clip["variant"] : null,
      },
      patch: {
        ...(typeof clip["kind"] === "string" ? { kind: clip["kind"] as never } : {}),
        ...(typeof clip["ref"] === "string" ? { ref: clip["ref"] } : {}),
        ...(typeof clip["pattern"] === "string" ? { pattern: clip["pattern"] } : {}),
        ...(typeof clip["params"] === "object" && clip["params"] !== null ? { params: clip["params"] as Record<string, string | number | boolean> } : {}),
      },
    }));
  }
}
