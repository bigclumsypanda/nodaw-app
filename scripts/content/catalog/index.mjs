import { BASS_PACKS } from "./basses.mjs";
import { DRUM_PACKS } from "./drums.mjs";
import { GEAR_PACKS } from "./gear.mjs";
import { GUITAR_PACKS } from "./guitars.mjs";
import { KEYS_PACKS } from "./keys.mjs";
import { ONESHOT_PACKS } from "./oneshots.mjs";
import { ORCHESTRA_PACKS } from "./orchestra.mjs";
import { WIND_PACKS } from "./winds.mjs";
import { WORLD_PACKS } from "./world.mjs";

export { CONTENT_SOURCES } from "./sources.mjs";

export const CONTENT_PACKS = [...KEYS_PACKS, ...DRUM_PACKS, ...GUITAR_PACKS, ...BASS_PACKS, ...WIND_PACKS, ...ORCHESTRA_PACKS, ...WORLD_PACKS, ...ONESHOT_PACKS, ...GEAR_PACKS];
