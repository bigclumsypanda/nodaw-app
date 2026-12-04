import type { ProviderKind } from "@/Application/Ports/Types/ProviderKind";

// Claude subscription sign-in is hidden: Anthropic's terms do not allow third-party apps to use it and the provider refuses such tokens.
export const HIDDEN_SUBSCRIPTION_LOGIN_KINDS: ReadonlySet<ProviderKind> = new Set<ProviderKind>(["anthropic"]);
