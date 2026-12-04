export type SongPluginParamLookup = (track: string, target: string) => { readonly range: readonly [number, number]; readonly value: number } | null;
