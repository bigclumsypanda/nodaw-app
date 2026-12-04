import type { PersistenceStatus } from "@/Application/Projects/ProjectFiles/Types/PersistenceStatus";

export const PERSISTENCE_STATUS_TONE = {
  saved: "bg-success",
  saving: "bg-info animate-pulse",
  unsaved: "bg-warning",
  "save-error": "bg-destructive",
  "external-conflict": "bg-destructive",
} satisfies Record<PersistenceStatus, string>;
