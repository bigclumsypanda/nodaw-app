import { MACRO_TARGETS } from "@/Domain/Transactions/Config/MacroTargets";

export const MACRO_TARGET_SCHEMA = {
  type: "string",
  description: `One of ${
    [...MACRO_TARGETS].join(", ")
  }; a plugin sound also sound.param:<id>, a plugin effect chain.param:<id>, an effect of the track's set_effects chain fx.<slot>.<param> (as automate names it; range and default in the effect's own units, e.g. fx.glue.ratio range=1.5..6), a plugin effect's own parameter fx.<alias>.param:<id> (in the plugin's range, from find_sounds details). send.room is the short room send beside send.space's long tail; punch, drive, width, echo and texture are set_mix values, not targets.`,
} as const;

export const MACRO_NAME_SCHEMA = {
  type: "string",
  description: "The slider's label, capitalised like the built-in ones: Swell, Air, Kick drive.",
} as const;
