import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { SONG_SCORE_CACHE_ENTRIES } from "../Config/SongScoreCacheConfig";
import type { SongScoreCacheEntry } from "../Types/SongScoreCacheEntry";

// Shared by every song view: treat the parsed score and expansion as read-only.
export class SongScoreCache
{
  private static readonly entries = new Map<string, SongScoreCacheEntry>();

  static parse(text: string): Score
  {
    return SongScoreCache.entry(text).score;
  }

  static expand(text: string): PerformedScore
  {
    const entry = SongScoreCache.entry(text);

    entry.performed ??= ExpansionEngine.expand(entry.score);

    return entry.performed;
  }

  private static entry(text: string): SongScoreCacheEntry
  {
    const cached = SongScoreCache.entries.get(text);

    if (cached !== undefined) {
      return cached;
    }

    const entry: SongScoreCacheEntry = { score: ScoreParser.parse({ text }), performed: null };

    if (SongScoreCache.entries.size >= SONG_SCORE_CACHE_ENTRIES) {
      const oldest = SongScoreCache.entries.keys().next().value;

      if (oldest !== undefined) {
        SongScoreCache.entries.delete(oldest);
      }
    }

    SongScoreCache.entries.set(text, entry);

    return entry;
  }
}
