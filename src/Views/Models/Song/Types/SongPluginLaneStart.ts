import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export type SongPluginLaneStart = (score: Score, track: string, target: string) => Promise<number | null>;
