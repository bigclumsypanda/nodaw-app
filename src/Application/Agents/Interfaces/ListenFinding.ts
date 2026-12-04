export type ListenFindingClass = "fault" | "contract" | "observation";

export interface ListenFinding
{
  readonly id: string;
  readonly class: ListenFindingClass;
  readonly location: { readonly fromFrame: number; readonly toFrame: number; readonly bar: number | null };
  readonly evidence: string;
  readonly confidence: number;
}
