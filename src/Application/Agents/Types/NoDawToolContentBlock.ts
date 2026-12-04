export type NoDawToolContentBlock = { readonly type: "text"; readonly text: string } | { readonly type: "image"; readonly mimeType: string; readonly data: string } | {
  readonly type: "audio";
  readonly mimeType: string;
  readonly data: string;
};
