export interface PickedSoundBank
{
  readonly name: string;
  readonly base64: string;
}

export interface SoundBankPort
{
  pickSoundBank(): Promise<PickedSoundBank | null>;
}
