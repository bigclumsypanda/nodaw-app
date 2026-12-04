import type { ProviderPreset } from "@/Application/Providers/Interfaces/ProviderPreset";
import type { ProviderSignIn } from "@/Application/Providers/Types/ProviderSignIn";

// The API key typed here is used once to sign in after saving and is never kept in any other state.
export interface PiProviderFormState
{
  readonly id: string | null;
  readonly preset: ProviderPreset | null;
  readonly name: string;
  readonly baseUrl: string;
  readonly signIn: ProviderSignIn;
  readonly key: string;
}
