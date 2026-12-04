export class HeavyTracks
{
  static of(load: ReadonlyMap<string, number> | undefined, percent: number): { readonly track: string; readonly percent: number }[]
  {
    return [...(load ?? new Map<string, number>())]
      .filter(([, cost]) => cost > percent)
      .sort((left, right) => right[1] - left[1])
      .map(([track, cost]) => ({ track, percent: Math.round(cost) }));
  }
}
