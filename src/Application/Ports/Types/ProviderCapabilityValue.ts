import type { ProviderCapabilityState } from "@/Application/Ports/Types/ProviderCapabilityState";

// Booleans and null stay accepted for records written before the tri-state; normalize to yes/no/unknown before persisting.
export type ProviderCapabilityValue = ProviderCapabilityState | boolean | null;
