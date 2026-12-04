export const EXAMPLE_SCORE = `song tempo=92 key=D:dorian meter=4/4 swing=0.12 seed=7 gen=1
form intro:4 A:8 B:8 A:8 B/calm:8 outro:4
chords A: i7 | IV9 | i7 | bVII
chords B: bIII | bVII | iv7 | V7sus4
track pad sound=synth/warm-pad role=pad
track bass sound=sfz/vcsl/upright role=bass
track drums sound=drum/kit-trap role=drums
track lead sound=sfz/vcsl/flute role=lead
layer drums/intense of drums level=2 sound=drum/kit-trap
pad A chord voicing=spread
pad B chord voicing=spread
bass A line "c1 . c3 . c1' . c3 c2"
bass B line "c1 . c3 . c1' . c3 c2"
drums A drums hats=x*8 humanize=0.3 "k . . . s . . k . . k . s . . ."
drums B @A fill=every:4
lead B melody "5 6 | 1' - 7 6 | 5 - 3 - | 2 - - -"
lead A#2 melody "3 - 5 - | 6 5 3 - | 2 - 1 - | 1 - - -"
lead B/calm notes "a4:1/2:v70 g4:1/4 f4:1/4 | e4:1/1"
macro pad.brightness = sound.cutoff range=0.2..0.9 curve=exp default=0.5
macro drums.energy = gen.density range=0.3..1 default=0.6
mix bass level=3 space=0.1 ; lead space=0.35 brightness=0.6
master target=streaming
`;

export const SPEC_EXAMPLE_SCORE = `song tempo=92 key=D:dorian meter=4/4 swing=0.12 seed=7 gen=1
form intro:4 A:8 B:8 A:8 B/calm:8 outro:4
# occurrences: intro#1 A#1 B#1 A#2 B/calm#1 outro#1

chords A: i7 | IV9 | i7 | bVII
chords B: bIII | bVII | iv7 | V7sus4

track pad   sound=synth/warm-pad    role=pad
track bass  sound=sfz/vcsl/upright  role=bass
track drums sound=drum/kit-trap         role=drums
track lead  sound=sfz/vcsl/flute    role=lead
layer drums/intense of drums level=2 sound=drum/kit-trap

pad   A,B chord  voicing=spread
bass  A,B line   "c1 . c3 . c1' . c3 c2"
drums A   "k . . . s . . k . . k . s . . ." hats="x*8" humanize=0.3
drums B   @A fill=every:4
lead  B   melody "5 6 | 1' - 7 6 | 5 - 3 - | 2 - - -"
lead  A#2 melody "3 - 5 - | 6 5 3 - | 2 - 1 - | 1 - - -"
lead  B/calm notes "a4:1/2:v70 g4:1/4 f4:1/4 | e4:1/1"

macro pad.brightness = sound.cutoff range=0.2..0.9 curve=exp default=0.5
macro drums.energy = gen.density range=0.3..1 default=0.6

mix bass level=3 space=0.1 ; lead space=0.35 brightness=0.6
master target=streaming
`;

export const BATTLE_SCORE = `song tempo=140 key=E:phrygian meter=4/4 seed=11 gen=1
form A:4 A/calm:4 A:4
chords A: i | bII | bVII | i
track brass sound=synth/brass role=pad
track drums sound=kit/metal role=drums
layer drums/intense of drums level=2 sound=kit/metal-hard
layer drums/max of drums level=2 sound=kit/metal-max
brass A chord voicing=spread "1 - - - 1 - - -"
brass A/calm chord voicing=close "1 . . . . . . ."
drums A "k . s . k . s k" hats="h*8"
drums A/calm "k . . . s . . ."
drums/intense A "k k s k k k s k"
drums/max A "k k s k k k s k"
macro brass.brightness = sound.cutoff range=0.1..1 default=0.7
macro drums.energy = gen.density range=0.2..1 default=0.8
mix brass level=-2 ; drums level=0
master target=streaming
`;

export const KEYCHANGE_SCORE = `song tempo=100 key=C:major meter=3/4 seed=4 gen=1
form A:2 B:2
section B key=G:mixolydian tempo=112
chords A: I | V
chords B: I | bVII
track flute sound=sfz/vcsl/flute role=lead
flute A notes "c5:1/4:v80 d5:1/4 e5:1/4 | g5:1/2:v90 e5:1/4"
flute B abc "G A B | c2 B/2 A/2"
macro flute.air = sound.breath default=0.4
mix flute level=0
master target=streaming
`;
