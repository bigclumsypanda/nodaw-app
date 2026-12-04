import type { ClipParamControl } from "./ClipParamControl";

export interface ClipStyleView
{
  readonly kind: string;
  readonly styles: readonly string[];
  readonly style: string | null;
  readonly pattern: string | null;
  readonly controls: readonly ClipParamControl[];
  readonly phrasing: readonly ClipParamControl[];
}
