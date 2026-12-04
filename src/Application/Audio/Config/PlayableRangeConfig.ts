import type { ClipKind } from "@/Domain/Music/Score/Types/ScoreAst";

export const GENERATED_REGISTER_CLIPS: ReadonlySet<ClipKind> = new Set(["chord", "arp", "line"]);
