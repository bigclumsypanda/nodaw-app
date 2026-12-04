import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export type ProjectScoreCommit = (next: ProjectFile, summary: string, scope: string) => void;
