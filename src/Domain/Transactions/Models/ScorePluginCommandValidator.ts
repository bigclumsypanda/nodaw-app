import { PLUGIN_ID_PATTERN, SCORE_CHAIN_PARAM_TARGET, SCORE_PLUGIN_PARAM_TARGET, SCORE_PLUGIN_SLUG_PATTERN, SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScorePluginCommandValidator
{
  static setPlugin(command: Extract<ScoreCommand, { kind: "setPlugin" }>): string | null
  {
    return ScorePluginCommandValidator.slug(command.slug)
      ?? (PLUGIN_ID_PATTERN.test(command.id) ? null : `CLAP plugin id \`${command.id}\` is not valid (e.g. \`org.surge-synth-team.surge-xt\`).`);
  }

  static slug(slug: string): string | null
  {
    return SCORE_PLUGIN_SLUG_PATTERN.test(slug) ? null : `Plugin alias \`${slug}\` must be lowercase letters, digits and dashes, starting with a letter (at most 32).`;
  }

  static soundReference(score: Score, sound: string | null | undefined): string | null
  {
    if (sound === null || sound === undefined || !sound.startsWith("plugin/")) {
      return null;
    }

    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(sound);

    if (match === null) {
      return `Plugin sound \`${sound}\` must look like \`plugin/<plugin alias>/<sound name>\`.`;
    }

    if (!score.plugins.some((plugin) => plugin.slug === match[1])) {
      return `Sound \`${sound}\` uses plugin alias \`${match[1]}\`, which is not declared; add \`plugin ${
        match[1]
      } = <clap id>\` first, or assign a plugin preset with set_sound (it declares the plugin and captures the sound).`;
    }

    return null;
  }

  static isParamTarget(target: string): boolean
  {
    return SCORE_PLUGIN_PARAM_TARGET.test(target) && Number(target.slice("sound.param:".length)) <= 0xffff_ffff;
  }

  static isChainParamTarget(target: string): boolean
  {
    return SCORE_CHAIN_PARAM_TARGET.test(target) && Number(target.slice("chain.param:".length)) <= 0xffff_ffff;
  }
}
