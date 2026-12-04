import type { TakeClipTake } from "@/Application/Audio/Interfaces/TakeClipTake";

export type TakeClipRead = Omit<TakeClipTake, "sha256" | "name"> & { readonly revision: number };
