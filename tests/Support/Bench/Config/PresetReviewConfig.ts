export const PRESET_REVIEW_PHRASES: Readonly<Record<string, string>> = {
  pad: 't A chord voicing=spread vel=70 "1 - - - - - - -"',
  keys: 't A chord vel=74 humanize=0.2 "1 . . 1 . . 1 ."',
  lead: 't A melody vel=80 humanize=0.2 "5 . 3 . 1 - 2 . | 3 - - - 5 . 6 . | 1\' - 7 . 6 . 5 . | 4 . 5 . 2 - - -"',
  melody: 't A melody vel=80 humanize=0.2 "5 . 3 . 1 - 2 . | 3 - - - 5 . 6 . | 1\' - 7 . 6 . 5 . | 4 . 5 . 2 - - -"',
  bass: 't A line oct=-1 vel=84 humanize=0.15 "c1 . c1 . c5 . c1 c8"',
  arp: "t A arp rate=1/16 direction=up range=2 vel=66",
  drums: 't A "k . s . k k s . | k . s . k . s s" hats="x*8" humanize=0.1',
  fx: 't A line vel=80 "1 - - - - - - - | . . . . . . . . | 5 - - - - - - - | . . . . . . . ."',
};

export const PRESET_REVIEW_HEAD = ["song tempo=100 key=C:major meter=4/4 seed=101 gen=1 feel=off", "form A:4", "chords A: I | vi | IV | V"];
