export interface SongCreditSource
{
  readonly value: string;
  readonly from: "song" | "project" | "app";
}
