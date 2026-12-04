// Biquad magnitudes from the Audio EQ Cookbook, the same formulas BiquadFilterNode uses, so a drawn
// curve matches what the page plays without creating an AudioContext before a click.

const SAMPLE_RATE = 48000;

function coefficients(type, frequency, q, gainDb)
{
  const w0 = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  const a = 10 ** (gainDb / 40);

  switch (type) {
    case "lowpass":
      return [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];
    case "highpass":
      return [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];
    case "peaking":
      return [1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a];
    case "highshelf": {
      const shelf = 2 * Math.sqrt(a) * (sin / 2) * Math.SQRT2;

      return [
        a * (a + 1 + (a - 1) * cos + shelf),
        -2 * a * (a - 1 + (a + 1) * cos),
        a * (a + 1 + (a - 1) * cos - shelf),
        a + 1 - (a - 1) * cos + shelf,
        2 * (a - 1 - (a + 1) * cos),
        a + 1 - (a - 1) * cos - shelf,
      ];
    }
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

export function magnitudeDb(filter, frequency)
{
  const [b0, b1, b2, a0, a1, a2] = coefficients(filter.type, filter.frequency, filter.q ?? Math.SQRT1_2, filter.gain ?? 0);
  const w = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);
  const numReal = b0 + b1 * cos1 + b2 * cos2;
  const numImag = -(b1 * sin1 + b2 * sin2);
  const denReal = a0 + a1 * cos1 + a2 * cos2;
  const denImag = -(a1 * sin1 + a2 * sin2);
  const magnitude = Math.hypot(numReal, numImag) / Math.hypot(denReal, denImag);

  return 20 * Math.log10(Math.max(magnitude, 1e-6));
}

const LOW_HZ = 20;
const HIGH_HZ = 20000;

export function xForHz(hz, width)
{
  return (Math.log(hz / LOW_HZ) / Math.log(HIGH_HZ / LOW_HZ)) * width;
}

function hzForX(x, width)
{
  return LOW_HZ * (HIGH_HZ / LOW_HZ) ** (x / width);
}

/** SVG paths of a chain's response on a log axis: the curve and the area down to the floor. */
export function responsePaths(filters, { width, height, topDb, bottomDb })
{
  const points = [];

  for (let x = 0; x <= width; x += 2) {
    const hz = hzForX(x, width);
    const db = filters.reduce((sum, filter) => sum + magnitudeDb(filter, hz), 0);
    const clamped = Math.min(topDb, Math.max(bottomDb, db));
    const y = ((topDb - clamped) / (topDb - bottomDb)) * height;
    points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
  }

  const curve = `M${points.join(" L")}`;

  return { curve, fill: `${curve} L${width} ${height} L0 ${height} Z` };
}

const SVG = "http://www.w3.org/2000/svg";

const GRID_HZ = [[100, "100 Hz"], [1000, "1 kHz"], [10000, "10 kHz"]];

/**
 * Frequency gridlines, plus a 0 dB line when it is in range. The plot stretches to its box, so the
 * labels are HTML in `axis`, placed in percent, and never distort.
 */
export function drawGrid(group, { width, height, topDb, bottomDb }, axis)
{
  group.replaceChildren();
  axis?.replaceChildren();

  for (const [hz, label] of GRID_HZ) {
    const x = xForHz(hz, width);
    const line = document.createElementNS(SVG, "line");
    line.setAttribute("x1", x.toFixed(1));
    line.setAttribute("x2", x.toFixed(1));
    line.setAttribute("y1", "0");
    line.setAttribute("y2", String(height));
    group.append(line);

    if (axis) {
      const text = document.createElement("span");
      text.textContent = label;
      text.style.setProperty("--x", `${((x / width) * 100).toFixed(2)}%`);
      axis.append(text);
    }
  }

  if (topDb > 0 && bottomDb < 0) {
    const y = (topDb / (topDb - bottomDb)) * height;
    const line = document.createElementNS(SVG, "line");
    line.setAttribute("x1", "0");
    line.setAttribute("x2", String(width));
    line.setAttribute("y1", y.toFixed(1));
    line.setAttribute("y2", y.toFixed(1));
    group.append(line);
  }
}

export function formatHz(hz)
{
  return hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${Math.round(hz)} Hz`;
}
