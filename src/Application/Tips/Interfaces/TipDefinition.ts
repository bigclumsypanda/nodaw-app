import type { TipId } from "../Types/TipId";

export interface TipDefinition
{
  readonly id: TipId;
  readonly kind: "action" | "info";
  readonly anchor: string;
  readonly destination?: string;
  readonly maxShows: number;
  readonly after?: { readonly turns: number; readonly minutes: number };
}
