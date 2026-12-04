import type { ProjectAssetStore } from "@/Application/Projects/ProjectFiles/Models/ProjectAssetStore";

export type SoundEffectAssets = Pick<ProjectAssetStore, "soundTexts" | "setSound" | "sample" | "addGeneratedSample" | "registeredSamples" | "epoch">;
