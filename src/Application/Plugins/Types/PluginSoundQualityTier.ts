import type { SoundQualityTier } from "@/Application/Audio/Interfaces/SoundQualityTier";

export type PluginSoundQualityTier = Extract<SoundQualityTier, "prepared" | "pro-plugin" | "good-plugin" | "plugin" | "other-plugin" | "basic-plugin" | "unfinished" | "effect">;
