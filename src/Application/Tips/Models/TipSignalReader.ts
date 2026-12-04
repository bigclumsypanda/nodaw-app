import type { AgentScoreChange } from "@/Application/Projects/ProjectFiles/Types/AgentScoreChange";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { TipSignal } from "../Types/TipSignal";

export class TipSignalReader
{
  static of(change: AgentScoreChange): readonly TipSignal[]
  {
    return change.kind === "commands" ? TipSignalReader.ofCommands(change.commands) : TipSignalReader.ofScore(change.text);
  }

  private static ofCommands(commands: readonly ScoreCommand[]): readonly TipSignal[]
  {
    return commands.flatMap((command): readonly TipSignal[] => {
      if (command.kind === "setTrack" && command.sound !== undefined && command.sound !== "") {
        return [{ kind: "sound", track: command.track }];
      }

      if (command.kind === "setEffects" && command.slots.length > 0 && TipSignalReader.isTrack(command.target)) {
        return [{ kind: "effects", track: command.target }];
      }

      return [];
    });
  }

  private static ofScore(text: string): readonly TipSignal[]
  {
    const score = ScoreParser.parse({ text });
    const sounds = score.tracks.filter((track) => track.sound !== "").map((track): TipSignal => ({ kind: "sound", track: track.name }));
    const effects = score.effects.filter((chain) => chain.slots.length > 0 && TipSignalReader.isTrack(chain.target)).map((chain): TipSignal => ({ kind: "effects", track: chain.target }));

    return [...sounds, ...effects];
  }

  private static isTrack(target: string): boolean
  {
    return !target.includes(":") && target !== "master";
  }
}
