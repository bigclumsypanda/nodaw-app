// Inputs: left, right and the cutoff in Hz per sample; `k` is the feedback coefficient (4 self-oscillates).
import("stdfaust.lib");

declare name "nodaw_ladder";

k = hslider("k", 1, 0, 3.95, 0.001);

process(left, right, cutoff) = ve.lowpassLadder4(k, cutoff, left), ve.lowpassLadder4(k, cutoff, right);
