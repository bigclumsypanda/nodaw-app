// Logical path inside the skill, never a host path.
export interface ProjectSkillResourceSnapshot
{
  readonly relativePath: string;
  readonly content: string;
  readonly contentType: string;
  readonly createdAt: string;
}
