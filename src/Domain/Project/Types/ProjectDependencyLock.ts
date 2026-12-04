export interface ProjectDependencyLock
{
  readonly id: string;
  readonly version: string;
  readonly hash: string;
  readonly origin?: "user";
}
