export class ToolErrorMessage
{
  static of(error: unknown, limit = 200): string
  {
    if (typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string") {
      return (error as { message: string }).message.slice(0, limit);
    }

    return String(error).slice(0, limit);
  }
}
