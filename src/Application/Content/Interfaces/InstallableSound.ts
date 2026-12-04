export interface InstallableSound
{
  readonly installable: true;
  readonly pack: string;
  readonly packName: string;
  readonly license: string;
  readonly shareAlike: boolean;
  readonly downloadMb: number;
  readonly instruments: readonly { readonly id: string; readonly name: string; readonly description: string }[];
}
