import type { FX_CHAIN_BUSES } from "../Config/FxKinds";

export type FxChainTargetRef = { readonly kind: "track"; readonly id: string } | { readonly kind: "bus"; readonly bus: (typeof FX_CHAIN_BUSES)[number] } | { readonly kind: "master" };
