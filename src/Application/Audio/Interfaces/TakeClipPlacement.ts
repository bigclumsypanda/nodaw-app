import type { PerformedAudioClip } from "@/Domain/Music/Expansion/Types/PerformedTypes";

export type TakeClipPlacement = Pick<PerformedAudioClip, "bars" | "tempo" | "meterNum" | "meterDen" | "keyTonic" | "keyMode" | "params" | "following">;
