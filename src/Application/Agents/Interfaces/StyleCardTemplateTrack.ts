export interface StyleCardTemplateTrack
{
  readonly id: string;
  readonly role: "bass" | "pad" | "keys" | "lead" | "arp" | "drums" | "fx";
  readonly sound: string;
  readonly chain?: string;
}
