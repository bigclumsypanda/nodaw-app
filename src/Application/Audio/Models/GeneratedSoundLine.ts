import type { GeneratedSoundInfo } from "../Interfaces/GeneratedSoundInfo";

// The prompt runs to the end of the line: it may hold spaces but no `|` or line break.
export class GeneratedSoundLine
{
  private static readonly PATTERN = /^generated\s+model=([a-z0-9][a-z0-9/-]*)@([A-Za-z0-9.+-]+)\s+seed=(\d+)\s+seconds=(\d+(?:\.\d+)?)(?:\s+onset=(\d+(?:\.\d+)?))?\s+prompt=(.+)$/u;

  static isLine(line: string): boolean
  {
    return /^generated(\s|$)/u.test(line.trim());
  }

  static parse(line: string): GeneratedSoundInfo | null
  {
    const match = GeneratedSoundLine.PATTERN.exec(line.trim());

    if (match === null) {
      return null;
    }

    const [, model = "", version = "", seed = "0", seconds = "0", onset, prompt = ""] = match;

    return { model, version, seed: Number(seed), seconds: Number(seconds), ...(onset === undefined ? {} : { onset: Number(onset) }), prompt: prompt.trim() };
  }

  static format(info: GeneratedSoundInfo): string
  {
    const prompt = info.prompt.replace(/[|\r\n]+/gu, " ").trim();

    const onset = info.onset === undefined ? "" : ` onset=${info.onset}`;

    return `generated model=${info.model}@${info.version} seed=${info.seed} seconds=${info.seconds}${onset} prompt=${prompt}`;
  }

  static read(recipe: string): GeneratedSoundInfo | null
  {
    for (const line of recipe.split(/[|\n]/u)) {
      if (GeneratedSoundLine.isLine(line)) {
        return GeneratedSoundLine.parse(line);
      }
    }

    return null;
  }
}
