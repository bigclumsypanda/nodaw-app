// `content` is untrusted text and is never executed; `path` is never a host path.
export interface ProjectSkillResource
{
  readonly path: string;
  readonly contentType: string;
  readonly content: string;
}
