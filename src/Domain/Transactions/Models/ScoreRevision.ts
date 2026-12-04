export class ScoreRevision
{
  static of(scoreText: string): string
  {
    let hash = 0x811c9dc5;

    for (let index = 0; index < scoreText.length; index += 1) {
      hash ^= scoreText.charCodeAt(index) ?? 0;
      hash = Math.imul(hash, 0x01000193);
    }

    return (hash >>> 0).toString(16);
  }
}
