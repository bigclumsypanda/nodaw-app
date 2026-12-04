export interface ContentInventoryEntry
{
  readonly id: string;
  readonly version: string;
  readonly hash: string;
  readonly origin?: "user";
}

export interface ContentInventory
{
  lookup(id: string): ContentInventoryEntry | null;
}
