export interface ProjectChatThreadRef
{
  readonly getThreadId: () => string | undefined;
  readonly ensureThreadId: () => Promise<string>;
}
