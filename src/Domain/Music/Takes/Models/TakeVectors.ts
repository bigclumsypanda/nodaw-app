export class TakeVectors
{
  static cosine(left: readonly number[], right: readonly number[]): number
  {
    let dot = 0;
    let leftNorm = 0;
    let rightNorm = 0;

    for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
      const a = left[index] ?? 0;
      const b = right[index] ?? 0;

      dot += a * b;
      leftNorm += a * a;
      rightNorm += b * b;
    }

    const norm = Math.sqrt(leftNorm * rightNorm);

    return norm > 0 ? dot / norm : 1;
  }

  static mean(vectors: readonly (readonly number[])[]): number[]
  {
    const length = vectors[0]?.length ?? 0;
    const sum = new Array<number>(length).fill(0);

    for (const vector of vectors) {
      for (let index = 0; index < length; index += 1) {
        sum[index] = (sum[index] ?? 0) + (vector[index] ?? 0);
      }
    }

    return sum.map((value) => value / Math.max(1, vectors.length));
  }

  static unit(vector: readonly number[]): number[]
  {
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));

    return vector.map((value) => (norm > 0 ? value / norm : 0));
  }

  static zscores(values: readonly number[]): number[]
  {
    const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
    const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length));

    return values.map((value) => (deviation > 1e-9 ? (value - mean) / deviation : 0));
  }

  static wordOverlap(left: string, right: string): number
  {
    const words = (text: string): Set<string> => new Set(text.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((word) => word.length > 1));
    const a = words(left);
    const b = words(right);
    const union = new Set([...a, ...b]);
    const shared = [...a].filter((word) => b.has(word)).length;

    return union.size === 0 ? 0 : shared / union.size;
  }
}
