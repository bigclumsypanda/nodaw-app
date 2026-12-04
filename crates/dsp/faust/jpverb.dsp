// JPverb by Julian Parker, from Faust's reverbs.lib (MIT); fully wet.
import("stdfaust.lib");

declare name "nodaw_jpverb";

t60 = hslider("t60", 2, 0.1, 60, 0.01);
damp = hslider("damp", 0.3, 0, 1, 0.01);
size = hslider("size", 1, 0.5, 5, 0.01);
earlyDiff = hslider("earlyDiff", 0.707, 0, 1, 0.001);
modDepth = hslider("modDepth", 0.1, 0, 1, 0.001);
modFreq = hslider("modFreq", 2, 0, 10, 0.01);
low = hslider("low", 1, 0, 1, 0.01);
mid = hslider("mid", 1, 0, 1, 0.01);
high = hslider("high", 1, 0, 1, 0.01);
lowCutoff = hslider("lowCutoff", 500, 100, 6000, 1);
highCutoff = hslider("highCutoff", 2000, 1000, 10000, 1);

process = re.jpverb(t60, damp, size, earlyDiff, modDepth, modFreq, low, mid, high, lowCutoff, highCutoff);
