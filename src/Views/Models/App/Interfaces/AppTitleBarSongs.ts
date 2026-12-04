export interface AppTitleBarSongs
{
  readonly items: readonly { readonly id: string; readonly name: string; readonly durationSeconds: number }[];
  readonly activeId: string;
  readonly onActivate: (id: string) => void;
  readonly onCreate: () => void;
  readonly onDuplicate: () => void;
  readonly onRename: () => void;
  readonly onRemove: () => void;
  readonly onShowAll: () => void;
}
