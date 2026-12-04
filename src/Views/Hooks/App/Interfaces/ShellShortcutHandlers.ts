export interface ShellShortcutHandlers
{
  readonly projectOpen: boolean;
  readonly onOpen: () => void;
  readonly onSave: (saveAs: boolean) => void;
  readonly onStepSong: (direction: -1 | 1) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
}
