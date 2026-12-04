import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { RecentValueCache } from "@/Shared/Lib/Models/RecentValueCache";

import { SCORE_PARSE_MEMO_ENTRIES } from "../Config/ScoreParseMemoConfig";

export class ScoreParseMemo
{
  private static readonly parses = new RecentValueCache<string, Score>(SCORE_PARSE_MEMO_ENTRIES);

  static parse(text: string): Score
  {
    return ScoreParseMemo.parses.get(text, (key) => ScoreParser.parse({ text: key }));
  }
}
