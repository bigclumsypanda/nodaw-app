export interface WebAudioEnginePendingMessage
{
  readonly type: "plan" | "diff";
  readonly json: string;
}
