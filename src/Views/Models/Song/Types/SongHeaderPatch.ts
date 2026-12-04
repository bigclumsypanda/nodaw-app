import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export type SongHeaderPatch = Omit<Extract<ScoreCommand, { kind: "setHeader" }>, "kind">;
