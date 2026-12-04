import { AUTOMIX_PROFILES } from "@/Application/Audio/Config/AutoMixConfig";
import { REVERB_SPACES } from "@/Application/Audio/Config/ReverbSpacesConfig";
import type { AutoMixDecisionKind } from "@/Application/Audio/Interfaces/AutoMixDecisionKind";
import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";
import { MIX_RANGES } from "@/Domain/Transactions/Config/MixRanges";

import type { MixCharacterParam } from "../Types/MixCharacterParam";
import type { MixFallbackControl } from "../Types/MixFallbackControl";

export const MIX_DRAWER_LEVEL_RANGE: readonly [number, number] = MIX_RANGES["level"] ?? [-60, 6];

export const MIX_DRAWER_PAN_RANGE: readonly [number, number] = MIX_RANGES["pan"] ?? [-1, 1];

export const MIX_DRAWER_MASTER_RANGE: readonly [number, number] = [-24, 6];

export const MIX_DRAWER_LEVEL_STEP = 0.1;

export const MIX_DRAWER_LEVEL_TICKS: readonly number[] = [12, 6, 0, -6, -12, -24, -36, -60];

export const MIX_DRAWER_MASTER_TICKS: readonly number[] = [-24, -18, -12, -6, 0, 6];

export const MIX_DRAWER_PAN_TICKS: ReadonlyArray<{ readonly value: number; readonly label?: string }> = [
  { value: -100, label: "L" },
  { value: -50 },
  { value: 0, label: "C" },
  { value: 50 },
  { value: 100, label: "R" },
];

export const MIX_DRAWER_CONTROL_LIMIT = 4;

export const MIX_DRAWER_MIX_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  brightness: MIX_RANGES["brightness"] ?? [0, 1],
  space: MIX_RANGES["space"] ?? [0, 1],
  drive: MIX_RANGES["drive"] ?? [0, 1],
  width: MIX_RANGES["width"] ?? [0, 1],
  punch: MIX_RANGES["punch"] ?? [0, 1],
  echo: MIX_RANGES["echo"] ?? [0, 1],
  texture: MIX_RANGES["texture"] ?? [0, 1],
  room: MIX_RANGES["room"] ?? [0, 1],
  filter: MIX_RANGES["filter"] ?? [0, 1],
  lowcut: MIX_RANGES["lowcut"] ?? [0, 1],
  gate: MIX_RANGES["gate"] ?? [0, 1],
  crush: MIX_RANGES["crush"] ?? [0, 1],
  stutter: MIX_RANGES["stutter"] ?? [0, 1],
  level: MIX_DRAWER_LEVEL_RANGE,
  pan: MIX_DRAWER_PAN_RANGE,
};

export const MIX_DRAWER_FALLBACK_CONTROLS: readonly { readonly name: MixFallbackControl; readonly target: string; readonly value: number }[] = [
  { name: "brightness", target: "mix.brightness", value: 0.5 },
  { name: "space", target: "send.space", value: 0 },
  { name: "room", target: "mix.room", value: 0 },
];

export const MIX_DRAWER_AUTOMATION_TARGETS: Readonly<Record<string, string>> = {
  "mix.level": "level",
  "mix.pan": "pan",
  "send.space": "space",
  "mix.space": "space",
  "mix.room": "room",
  "send.room": "room",
};

export const MIX_DRAWER_CONTROL_LABELS: Readonly<Record<MixFallbackControl, string>> = {
  brightness: "bootstrap.mixControlBrightness",
  space: "bootstrap.mixControlSpace",
  room: "bootstrap.mixControlRoom",
};

export const MIX_DRAWER_CHARACTER_PARAMS: readonly MixCharacterParam[] = ["drive", "width", "punch", "echo", "texture", "room", "filter", "lowcut", "gate", "crush", "stutter"];

export const MIX_DRAWER_LOUDNESS_TARGETS: readonly string[] = ["streaming", "game", "trailer", "ebu", "youtube", "apple"];

export const MIX_DRAWER_REVERB_SPACES: readonly ReverbSpace[] = Object.keys(REVERB_SPACES) as ReverbSpace[];

export const MIX_DRAWER_ROOM_STEP = 0.05;

export const MIX_DRAWER_AUTOMIX_OFF = "off";
export const MIX_DRAWER_AUTOMIX_CHOICES: readonly string[] = [...Object.keys(AUTOMIX_PROFILES), MIX_DRAWER_AUTOMIX_OFF];

export const MIX_DRAWER_GLUES: readonly string[] = ["clean", "tape", "console"];
export const MIX_DRAWER_MONO_CHOICES: readonly string[] = ["off", "80", "120", "160"];
export const MIX_DRAWER_WIDTH_RANGE: readonly [number, number] = [0, 2];

export const MIX_DRAWER_AUTO_KINDS: readonly AutoMixDecisionKind[] = ["trim", "hpf", "comp", "tilt", "cuts", "pan"];
