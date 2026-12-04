import type { PathOperation } from "../Types/PathOperation";
import type { PathScopeKind } from "../Types/PathScopeKind";

export const PATH_SEPARATOR_PATTERN = /[\\/]/;

// An `appData` scope must never authorize `document.write` and vice versa: kinds and operations are cross-checked.
export const ALLOWED_SCOPE_KINDS: Readonly<Record<PathOperation, ReadonlySet<PathScopeKind>>> = {
  "document.read": new Set(["userSelectedFile", "userSelectedDirectory", "projectRoot"]),
  "document.read_svg": new Set(["userSelectedFile", "userSelectedDirectory", "projectRoot"]),
  "document.write": new Set(["userSelectedFile", "userSelectedDirectory", "projectRoot"]),
  "document.reveal_in_folder": new Set([
    "userSelectedFile",
    "userSelectedDirectory",
    "projectRoot",
  ]),
  "appdata.read": new Set(["appData"]),
  "appdata.write": new Set(["appData"]),
  "cache.write": new Set(["appCache"]),
  "reference.read": new Set([
    "userSelectedFile",
    "userSelectedDirectory",
    "projectRoot",
    "appData",
  ]),
};
