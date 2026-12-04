import type { ClipParamControl } from "../Types/ClipParamControl";

export interface ClipChoiceChipsProps
{
  readonly entry: Extract<ClipParamControl, { readonly kind: "choice" }>;
  readonly label: string;
  readonly onChoose: (value: string) => void;
}
