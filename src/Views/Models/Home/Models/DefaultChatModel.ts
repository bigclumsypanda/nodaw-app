import type { PiProviderSummary } from "@/Application/Providers/Pi/Types/PiProviderSummary";

export class DefaultChatModel
{
  static of(providers: readonly PiProviderSummary[]): string | null
  {
    const provider = providers.find((candidate) => candidate.isDefault) ?? providers.find((candidate) => candidate.models.length > 0);
    const model = provider?.models.find((candidate) => candidate.id === provider.selectedModelId) ?? provider?.models.find((candidate) => candidate.isDefault) ?? provider?.models[0];

    return model?.name ?? null;
  }
}
