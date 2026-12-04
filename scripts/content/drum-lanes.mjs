export const GM_DRUM_LANES = {
  k: 36,
  s: 38,
  "s:rim": 40,
  "s:side": 37,
  h: 42,
  hh: 46,
  o: 46,
  p: 44,
  r: 51,
  rb: 53,
  c: 49,
  c2: 57,
  sp: 55,
  ch: 52,
  t1: 50,
  t2: 47,
  t3: 45,
  t4: 41,
  cl: 39,
  cb: 56,
  sh: 70,
  tb: 54,
};

export function gmDrumMap(notes = null)
{
  return Object.fromEntries(Object.entries(GM_DRUM_LANES).filter(([, note]) => notes === null || notes.includes(note)).map(([lane, note]) => [lane, { notes: [note] }]));
}
