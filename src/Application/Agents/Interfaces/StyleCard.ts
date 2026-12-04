import type { StyleCardTemplate } from "./StyleCardTemplate";

export interface StyleCard
{
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly template: StyleCardTemplate;
}
