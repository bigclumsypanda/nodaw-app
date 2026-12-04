export type McpContentBlock = { readonly type: "text"; readonly text: string } | { readonly type: "image"; readonly mimeType: string; readonly dataBase64: string } | {
  readonly type: "summary";
  readonly text: string;
};
