import type { DxSysexVoice } from "./DxSysexVoice";

export type DxSysexParseResult = { readonly ok: true; readonly voices: readonly DxSysexVoice[] } | { readonly ok: false; readonly error: string };
