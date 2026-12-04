export type TakeClipJob = { readonly id: string; readonly sha256: string; readonly done: Promise<boolean>; waiters: number };
