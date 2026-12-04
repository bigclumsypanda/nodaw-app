import type { ProjectFileSummary } from "@/Application/Home/Interfaces/ProjectFileSummary";

export type RecentProjectSummaryState = { readonly status: "ready"; readonly summary: ProjectFileSummary } | { readonly status: "unavailable" };
