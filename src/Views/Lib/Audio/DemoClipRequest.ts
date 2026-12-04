export interface DemoClipRequest
{
  readonly base64: string;
  readonly isCurrent: () => boolean;
  readonly onEnded: () => void;
}
