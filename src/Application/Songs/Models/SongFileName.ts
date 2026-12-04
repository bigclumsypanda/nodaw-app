export class SongFileName
{
  private static readonly MAX_LENGTH = 120;
  private static readonly UNSAFE = /[\\/:*?"<>|]/gu;
  private static readonly PATTERN_WORD = /\{(nn|n|song|project)\}/gu;

  static of(number: number, name: string): string
  {
    return `${String(number).padStart(2, "0")} ${SongFileName.safe(name, "Song")}`.slice(0, SongFileName.MAX_LENGTH).trim();
  }

  static from(pattern: string, song: { readonly number: number; readonly name: string; readonly project: string }): string
  {
    const words: Readonly<Record<string, string>> = { nn: String(song.number).padStart(2, "0"), n: String(song.number), song: song.name, project: song.project };
    const named = pattern.replace(SongFileName.PATTERN_WORD, (_match, word: string) => words[word] ?? "");

    return SongFileName.safe(named, SongFileName.of(song.number, song.name)).slice(0, SongFileName.MAX_LENGTH).trim();
  }

  static distinguishes(pattern: string): boolean
  {
    return /\{(nn|n|song)\}/u.test(pattern);
  }

  private static safe(name: string, fallback: string): string
  {
    const printable = [...name].map((character) => (character.charCodeAt(0) < 32 ? " " : character)).join("");
    const safe = printable.replace(SongFileName.UNSAFE, "-").replace(/\s+/gu, " ").trim().replace(/^\.+/u, "");

    return safe === "" ? fallback : safe;
  }
}
