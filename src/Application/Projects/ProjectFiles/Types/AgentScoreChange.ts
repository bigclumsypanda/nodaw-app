import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export type AgentScoreChange = { readonly kind: "commands"; readonly commands: readonly ScoreCommand[] } | { readonly kind: "score"; readonly text: string };
