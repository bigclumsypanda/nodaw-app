// Small page behaviors: the tool-call cards that mark score lines, copy buttons and the static charts.

import { drawGrid, responsePaths, xForHz } from "./curves.js";

export function setUpScoreDemo()
{
  const root = document.querySelector("[data-score-demo]");

  if (!root) {
    return;
  }

  const cards = [...root.querySelectorAll("[data-tool]")];
  const lines = [...root.querySelectorAll("[data-for]")];

  const select = (tool) => {
    for (const card of cards) {
      card.setAttribute("aria-pressed", String(card.dataset.tool === tool));
    }

    for (const line of lines) {
      line.classList.toggle("is-on", line.dataset.for === tool);
    }
  };

  for (const card of cards) {
    card.addEventListener("click", () => select(card.dataset.tool));
  }

  select(cards[0]?.dataset.tool);
}

export function setUpCopyButtons()
{
  const status = document.querySelector("[data-copy-status]");
  const hint = status?.textContent.trim() ?? "";

  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
      const source = document.getElementById(button.dataset.copy);
      const text = source?.textContent.trim() ?? "";

      try {
        await navigator.clipboard.writeText(text);
        button.classList.add("is-done");

        if (status) {
          status.textContent = "Copied to the clipboard.";
        }

        window.setTimeout(() => {
          button.classList.remove("is-done");

          if (status) {
            status.textContent = hint;
          }
        }, 2000);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(source);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);

        if (status) {
          status.textContent = "Selected: press Ctrl+C or Cmd+C to copy.";
        }
      }
    });
  }
}

/** fx keys = eq 250:-3 10k:+2:highshelf hp=90, drawn with the same math as the live curve. */
export function drawEffectCurve()
{
  const curve = document.querySelector("[data-fx-curve]");
  const fill = document.querySelector("[data-fx-fill]");
  const grid = document.querySelector("[data-fx-grid]");

  if (!curve || !fill || !grid) {
    return;
  }

  const plot = { width: 320, height: 110, topDb: 9, bottomDb: -15 };
  const chain = [
    { type: "highpass", frequency: 90, q: Math.SQRT1_2 },
    { type: "peaking", frequency: 250, q: 1, gain: -3 },
    { type: "highshelf", frequency: 10000, gain: 2 },
  ];
  const paths = responsePaths(chain, plot);
  drawGrid(grid, plot, document.querySelector("[data-fx-axis]"));
  curve.setAttribute("d", paths.curve);
  fill.setAttribute("d", paths.fill);
}

// The lo-fi profile's tonal target from NoDAW (TonalTargetsData.ts): 1/3-octave band levels in dB with
// their tolerance. The line is an example mix inside the corridor, not a measurement.
const THIRD_OCTAVE_HZ = [
  25,
  31.5,
  40,
  50,
  63,
  80,
  100,
  125,
  160,
  200,
  250,
  315,
  400,
  500,
  630,
  800,
  1000,
  1250,
  1600,
  2000,
  2500,
  3150,
  4000,
  5000,
  6300,
  8000,
  10000,
  12500,
  16000,
  20000,
];
const LOFI_BANDS = [
  -31.2,
  -29,
  -22.7,
  -16.7,
  -11.8,
  -9.8,
  -10.2,
  -10.6,
  -10.7,
  -10.5,
  -10.5,
  -11.5,
  -12.4,
  -13.5,
  -14.6,
  -15.5,
  -16.4,
  -17.5,
  -18.2,
  -19.6,
  -20.5,
  -21.6,
  -23,
  -25.1,
  -27.3,
  -29.4,
  -32.7,
  -37.3,
  -49.1,
  -54.9,
];
const LOFI_TOLERANCE = [6, 6, 6, 6, 3.8, 1.8, 1.7, 2.6, 2.9, 2, 1.5, 1.5, 2, 2.1, 2.1, 3.5, 3.6, 2.6, 4.2, 2.8, 5.5, 4.7, 6, 4.6, 6, 6, 6, 6, 6, 6];
const EXAMPLE_OFFSETS = [-2, -1.5, 0.5, 1.5, 1.2, 1.1, 0.8, 0.2, -0.6, -1, -0.4, 0.5, 0.9, 0.6, -0.2, -1.4, -2, -1.1, 0.4, 1.3, 1.8, 0.9, -0.5, -1.8, -2.6, -2.1, -1.2, 0.3, 1, 0.5];

export function drawToneChart()
{
  const band = document.querySelector("[data-tone-band]");
  const line = document.querySelector("[data-tone-line]");
  const axis = document.querySelector("[data-tone-axis]");

  if (!band || !line || !axis) {
    return;
  }

  const width = 300;
  const height = 110;
  const top = -4;
  const bottom = -62;
  const x = (hz) => 6 + (xForHz(hz, 1) - xForHz(25, 1)) / (xForHz(20000, 1) - xForHz(25, 1)) * (width - 12);
  const y = (db) => ((top - Math.min(top, Math.max(bottom, db))) / (top - bottom)) * (height - 14) + 2;

  const upper = THIRD_OCTAVE_HZ.map((hz, i) => `${x(hz).toFixed(1)} ${y(LOFI_BANDS[i] + LOFI_TOLERANCE[i]).toFixed(1)}`);
  const lower = THIRD_OCTAVE_HZ.map((hz, i) => `${x(hz).toFixed(1)} ${y(LOFI_BANDS[i] - LOFI_TOLERANCE[i]).toFixed(1)}`).reverse();
  band.setAttribute("d", `M${upper.join(" L")} L${lower.join(" L")} Z`);

  const mix = THIRD_OCTAVE_HZ.map((hz, i) => `${x(hz).toFixed(1)} ${y(LOFI_BANDS[i] + EXAMPLE_OFFSETS[i]).toFixed(1)}`);
  line.setAttribute("d", `M${mix.join(" L")}`);

  const svg = "http://www.w3.org/2000/svg";
  axis.replaceChildren(...[[31.5, "31"], [125, "125"], [500, "500"], [2000, "2k"], [8000, "8k"]].map(([hz, label]) => {
    const text = document.createElementNS(svg, "text");
    text.setAttribute("x", (x(hz) - 4).toFixed(1));
    text.setAttribute("y", String(height - 3));
    text.textContent = label;

    return text;
  }));
}
