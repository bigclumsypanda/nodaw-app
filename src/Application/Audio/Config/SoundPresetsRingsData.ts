import type { SoundMacroBinding } from "@/Application/Audio/Interfaces/SoundMacroBinding";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { RingsParams } from "@/Application/Audio/Types/RingsParams";

import { baseRings, LEVEL, macro, ringsPreset } from "./SoundPresetsCommonData";

function around(target: string, min: number, max: number, value: number): SoundMacroBinding
{
  return macro(target, min, max, "linear", (value - min) / (max - min));
}

function macros(params: RingsParams): Readonly<Record<string, SoundMacroBinding>>
{
  return {
    level: LEVEL,
    brightness: around("sound.cutoff", 0.1, 0.95, params.brightness),
    decay: around("sound.decay", 0.3, 0.98, params.damping),
    release: around("sound.release", 0, Math.min(0.9, params.damping), Math.min(params.releaseDamping, params.damping)),
    character: params.model === "fm" ? around("sound.drive", 0.2, 0.8, params.position) : around("sound.drive", 0.03, 0.5, params.position),
    material: around("sound.tone", 0, 1, params.structure),
  };
}

function preset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: RingsParams): SoundPreset
{
  return ringsPreset(id, roles, tags, description, params, macros(params));
}

export const RINGS_PRESETS: readonly SoundPreset[] = [
  preset(
    "rings/marimba",
    ["keys", "arp"],
    ["marimba", "mallet", "wood", "percussive"],
    "Modeled wooden marimba bar with a soft mallet; ostinatos, world grooves and gentle hooks.",
    baseRings({ structure: 0.23, brightness: 0.35, damping: 0.64, position: 0.3, releaseDamping: 0.45 }),
  ),
  preset(
    "rings/vibraphone",
    ["keys", "lead"],
    ["vibraphone", "vibes", "mallet", "metal", "jazz"],
    "Modeled vibraphone bar that rings until the damper falls on release; jazz, lounge and lo-fi melodies.",
    baseRings({ structure: 0.32, brightness: 0.45, damping: 0.78, position: 0.25, releaseDamping: 0.3 }),
  ),
  preset(
    "rings/steel-pan",
    ["keys", "lead"],
    ["steel-drum", "steelpan", "caribbean", "tropical"],
    "Modeled steel pan with a ringing metallic body; calypso, tropical house and sunny hooks.",
    baseRings({ structure: 0.45, brightness: 0.6, damping: 0.62, position: 0.35, releaseDamping: 0.5 }),
  ),
  preset(
    "rings/harp",
    ["arp", "keys"],
    ["harp", "plucked", "string", "classical", "gentle"],
    "Modeled harp string with a round pluck and a natural fade; arpeggios, fantasy and classical textures.",
    baseRings({ model: "string", structure: 0.25, brightness: 0.42, damping: 0.9, position: 0.25, releaseDamping: 0.5 }),
  ),
  preset(
    "rings/koto",
    ["keys", "lead"],
    ["koto", "plucked", "string", "japanese", "world"],
    "Modeled koto-like string plucked near the bridge, slightly stiff and bright; East Asian themes and plucked leads.",
    baseRings({ model: "string", structure: 0.3, brightness: 0.62, damping: 0.88, position: 0.3, releaseDamping: 0.45 }),
  ),
  preset(
    "rings/nylon-pluck",
    ["keys", "arp"],
    ["plucked", "string", "nylon", "warm", "acoustic-ish"],
    "Modeled warm plucked string with a soft attack; acoustic-leaning arpeggios and folk comping when no recording is installed.",
    baseRings({ model: "string", structure: 0.25, brightness: 0.38, damping: 0.82, position: 0.3, releaseDamping: 0.4 }),
  ),
  preset(
    "rings/sitar-drone",
    ["keys", "pad", "lead"],
    ["sitar", "sympathetic", "drone", "indian", "world"],
    "Modeled string with sympathetic partners that keep ringing; drones, raga-like melodies and psychedelic textures.",
    baseRings({ model: "sympathetic", structure: 0.5, brightness: 0.7, damping: 0.86, position: 0.2, releaseDamping: 0.65 }),
  ),
  preset(
    "rings/dulcimer",
    ["keys", "arp"],
    ["dulcimer", "hammered", "sympathetic", "folk"],
    "Modeled hammered strings with sympathetic shimmer; folk tunes, ballads and medieval colors.",
    baseRings({ model: "sympathetic", structure: 0.3, brightness: 0.8, damping: 0.72, position: 0.3, releaseDamping: 0.5 }),
  ),
  preset(
    "rings/hang-drum",
    ["keys", "arp"],
    ["hang", "handpan", "steel", "melodic-percussion", "world", "calm"],
    "Modeled handpan: a soft hand strike on a tuned steel shell with a warm hum; calm ostinatos, world and lo-fi grooves.",
    baseRings({ structure: 0.4, brightness: 0.35, damping: 0.8, position: 0.18, releaseDamping: 0.55, hardness: 0.15 }),
  ),
];
