// Raw OS arguments and cwd: untrusted input.
export interface ExternalOpenEvent
{
  readonly args: readonly string[];
  readonly cwd: string;
}
