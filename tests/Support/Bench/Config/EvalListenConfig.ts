import path from "node:path";

export const REPOSITORY_ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..");

export const LISTEN_CLI = path.join(REPOSITORY_ROOT, "target", "release", "examples", "listen_cli");

export const STEM_MEASURE = path.join(REPOSITORY_ROOT, "target", "release", "examples", "stem_measure");
