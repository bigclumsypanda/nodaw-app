export class McpSecretKey
{
  static for(reference: string): string
  {
    return `mcp:${reference}`;
  }
}
