import type { SongCreditField } from "./SongCreditField";

export type SongCredits = Readonly<Partial<Record<SongCreditField, string>>>;
