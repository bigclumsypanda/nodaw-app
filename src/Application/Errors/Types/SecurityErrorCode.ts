// Must match the dotted codes Rust serializes across IPC (src-tauri/src/security/error.rs).
export type SecurityErrorCode = "permission.denied" | "path.outside_scope" | "destination.invalid" | "native.unavailable" | "secure.store_unavailable" | "secure.store_corrupt";
