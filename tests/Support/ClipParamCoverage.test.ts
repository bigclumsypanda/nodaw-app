import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { CLIP_PARAMS } from "@/Domain/Music/Score/Config/ClipParams";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { REFERENCE_SONG_DIRECTORY } from "./Bench/Config/ReferenceSongBenchConfig";
import { BATTLE_SCORE, EXAMPLE_SCORE, KEYCHANGE_SCORE } from "./ScoreFixtures";

function recording(score: Score, read: Set<string>): Score
{
  const handler: ProxyHandler<Record<string, string | number | boolean>> = {
    get: (target, key, receiver) => {
      if (typeof key === "string") {
        read.add(key);
      }

      return Reflect.get(target, key, receiver) as unknown;
    },
    has: (target, key) => {
      if (typeof key === "string") {
        read.add(key);
      }

      return Reflect.has(target, key);
    },
  };

  return { ...score, clips: score.clips.map((clip) => ({ ...clip, params: new Proxy({ ...clip.params }, handler) })) };
}

describe("clip parameter coverage", () => {
  it("declares every parameter the generators read", () => {
    const songs = fs.readdirSync(REFERENCE_SONG_DIRECTORY).filter((file) => file.endsWith(".nds")).map((file) => fs.readFileSync(path.join(REFERENCE_SONG_DIRECTORY, file), "utf8"));
    const read = new Set<string>();

    for (const text of [...songs, EXAMPLE_SCORE, BATTLE_SCORE, KEYCHANGE_SCORE]) {
      ExpansionEngine.expand(recording(ScoreParser.parse({ text }), read));
    }

    expect([...read].filter((key) => !CLIP_PARAMS.has(key)).sort()).toEqual([]);
    expect(read.size).toBeGreaterThan(20);
  });
});
