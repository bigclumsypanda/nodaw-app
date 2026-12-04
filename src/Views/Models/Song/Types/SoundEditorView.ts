export type SoundEditorView = {
  readonly kind: "patch";
  readonly name: string;
  readonly text: string;
} | {
  readonly kind: "project";
  readonly name: string;
  readonly text: string;
} | {
  readonly kind: "declare";
  readonly name: string;
  readonly text: string;
} | {
  readonly kind: "none";
};
