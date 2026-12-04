// Translation keys: lane ids carry `:`, which i18next reserves.
export const CLIP_DRUM_LANE_LABELS: Readonly<Record<string, string>> = {
  k: "bootstrap.drumLane.kick",
  s: "bootstrap.drumLane.snare",
  "s:rim": "bootstrap.drumLane.rim",
  "s:side": "bootstrap.drumLane.sideStick",
  "s:ghost": "bootstrap.drumLane.ghost",
  h: "bootstrap.drumLane.closedHat",
  hh: "bootstrap.drumLane.halfOpenHat",
  o: "bootstrap.drumLane.openHat",
  p: "bootstrap.drumLane.pedalHat",
  r: "bootstrap.drumLane.ride",
  rb: "bootstrap.drumLane.rideBell",
  c: "bootstrap.drumLane.crash",
  c2: "bootstrap.drumLane.crash2",
  sp: "bootstrap.drumLane.splash",
  ch: "bootstrap.drumLane.china",
  t1: "bootstrap.drumLane.tom1",
  t2: "bootstrap.drumLane.tom2",
  t3: "bootstrap.drumLane.tom3",
  t4: "bootstrap.drumLane.tom4",
  cl: "bootstrap.drumLane.clap",
  cb: "bootstrap.drumLane.cowbell",
  sh: "bootstrap.drumLane.shaker",
  tb: "bootstrap.drumLane.tambourine",
};

export const CLIP_DRUM_CORE_LANES: readonly string[] = ["k", "s", "h", "o"];
