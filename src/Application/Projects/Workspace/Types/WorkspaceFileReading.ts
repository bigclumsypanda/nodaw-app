export type WorkspaceFileReading = { readonly kind: "image"; readonly mediaType: string; readonly dataBase64: string; readonly width: number | null; readonly height: number | null } | {
  readonly kind: "document";
  readonly text: string;
  readonly part: number;
  readonly parts: number;
} | {
  readonly kind: "take";
  readonly text: string;
  readonly part: number;
  readonly parts: number;
};
