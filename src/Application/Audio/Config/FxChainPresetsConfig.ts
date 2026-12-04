export const FX_CHAIN_PRESETS: Readonly<Record<string, { readonly about: string; readonly roles: readonly string[]; readonly chain: string }>> = {
  "vocal-bright": {
    about: "present, airy lead voice: low cut, presence and air, steady compression, a soft dotted-eighth echo",
    roles: ["vocal"],
    chain: "eq 300:-2 3k:+2 12k:+2.5:highshelf hp=100 | comp thr=-20 ratio=3 att=8 rel=120 makeup=2 | delay 1/8. fb=0.25 mix=0.12 damp=0.5",
  },
  "vocal-take": {
    about: "a sung take over a new backing: mud cut, presence, steady compression, a short dark plate",
    roles: ["vocal"],
    chain: "eq 250:-2 4k:+1.5 11k:+2:highshelf hp=90 | comp thr=-22 ratio=3.5 att=6 rel=100 makeup=2 | reverb plate-dark mix=0.12 pre=25",
  },
  "vocal-warm": {
    about: "close, warm voice (soul, folk, ballads): low-mid body, gentle compression, tape color, a small room",
    roles: ["vocal"],
    chain: "eq 180:+1:lowshelf 3k:+1 hp=80 | comp thr=-20 ratio=2.5 att=12 rel=160 makeup=1.5 | sat drive=3 tone=-0.2 mix=0.3 | reverb room-warm mix=0.12",
  },
  "vocal-rock": {
    about: "forward rock or rap voice: tight low cut, firm compression, drive, a slapback",
    roles: ["vocal"],
    chain: "eq 2.5k:+2 hp=120 | comp thr=-24 ratio=5 att=4 rel=80 makeup=3 | sat drive=5 mix=0.35 | delay 1/16 fb=0.1 mix=0.1",
  },
  "punchy-drums": {
    about: "drum punch: slower attack lets the hit through, transient lift, a little drive",
    roles: ["drums"],
    chain: "comp thr=-16 ratio=4 att=20 rel=120 makeup=2 | transient attack=0.4 sustain=-0.1 | sat drive=3 mix=0.4",
  },
  "drum-glue": { about: "gentle parallel glue for a drum group", roles: ["bus:drums", "drums"], chain: "comp thr=-12 ratio=2 att=30 rel=200 mix=0.6 | sat drive=2 mix=0.3" },
  "warm-keys": {
    about: "rounded keys: low shelf warmth, softened highs, light drive and chorus",
    roles: ["keys"],
    chain: "eq 200:+1.5:lowshelf 3k:-1.5 9k:-2:highshelf | sat drive=4 tone=-0.3 mix=0.5 | chorus voices=2 rate=0.4 depth=4 mix=0.2",
  },
  epiano: {
    about: "electric piano: mud cut, stereo tremolo, a touch of chorus",
    roles: ["keys"],
    chain: "eq 250:-1.5 hp=60 | tremolo rate=4.5 depth=0.25 spread=0.8 | chorus voices=2 rate=0.3 depth=3 mix=0.15",
  },
  "lofi-tape": {
    about: "lo-fi: band-limited, tape wobble and saturation",
    roles: ["keys", "pad", "arp", "lead"],
    chain: "eq hp=120 lp=7k | aw totape9 input=0.6 flutter=0.35 flutspd=0.4 | sat drive=6 tone=-0.5 mix=0.5",
  },
  "wide-pad": {
    about: "wide, clean pad: low cut, slow chorus, wider image with mono lows",
    roles: ["pad"],
    chain: "eq hp=150 | chorus voices=3 rate=0.3 depth=8 spread=1 mix=0.35 | width width=1.4 mono=150",
  },
  "strings-hall": { about: "strings or a soft pad in a hall: low cut, a little air, pre-delayed hall", roles: ["pad"], chain: "eq 9k:+1:highshelf hp=120 | reverb hall mix=0.2 pre=20" },
  "lead-synth": {
    about: "synth lead in front: low cut, presence, ping-pong dotted-eighth echo, wider with mono lows",
    roles: ["lead", "arp"],
    chain: "eq 4k:+1.5 hp=200 | delay 1/8. pingpong fb=0.3 mix=0.15 damp=0.4 | width width=1.3 mono=200",
  },
  "pluck-echo": {
    about: "plucks and arps: low cut, sixteenth ping-pong echo into a plate",
    roles: ["arp", "keys"],
    chain: "eq hp=180 | delay 1/16. pingpong fb=0.35 mix=0.18 | reverb plate-bright mix=0.12",
  },
  "bass-glue": {
    about: "solid bass: sub cleanup, low boost, mud cut, compression and grit",
    roles: ["bass"],
    chain: "eq 80:+1.5 250:-2 hp=35 | comp thr=-18 ratio=4 att=15 rel=150 makeup=2 | sat drive=5 tone=-0.2 mix=0.35",
  },
  "guitar-double": {
    about: "rhythm guitar bed: low cut, tamed mids, compression, slight chorus and width",
    roles: ["guitar", "keys"],
    chain: "eq 400:-2 hp=90 lp=10k | comp thr=-16 ratio=3 att=15 rel=100 | chorus voices=2 rate=0.2 depth=3 spread=1 mix=0.15 | width width=1.5",
  },
  "guitar-space": {
    about: "clean or acoustic guitar with room: low cut, gentle compression, a quarter echo and a small room",
    roles: ["guitar", "keys"],
    chain: "eq hp=100 | comp thr=-18 ratio=2.5 att=12 rel=120 | delay 1/4 fb=0.2 mix=0.1 damp=0.5 | reverb room-small mix=0.15",
  },
  "dub-echo": { about: "dub throw: long ping-pong dotted-quarter echo into a dark plate", roles: ["fx", "lead"], chain: "delay 1/4. pingpong fb=0.55 mix=0.3 damp=0.6 | reverb plate-dark mix=0.15" },
};
