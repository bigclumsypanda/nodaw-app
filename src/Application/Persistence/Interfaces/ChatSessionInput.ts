export interface ChatSessionInput
{
  readonly id: string;
  readonly title?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly projectId: string;
  readonly archivedScope?: string | null;
}
