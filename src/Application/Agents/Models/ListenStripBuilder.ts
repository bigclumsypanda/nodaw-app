import { LABEL_LANE, MAX_BAR_LABELS, TRACK_COLORS } from "../Config/ListenStripConfig";
import type { ListenStripInput, ListenView, NoteSpan } from "../Interfaces/ListenStripInput";
import { ListenNoteSpans } from "./ListenNoteSpans";

export class ListenStripBuilder
{
  static build(input: ListenStripInput): string
  {
    const width = input.width;
    const height = input.height;
    const margin = 8;
    const header = 20;
    const bodyTop = margin + header;
    const bodyBottom = height - margin - 14;
    const panels = ListenStripBuilder.panels(input.view, bodyTop, bodyBottom);
    const spans = ListenNoteSpans.from(input);
    const parts: string[] = [];

    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`);
    parts.push(`<rect width="${width}" height="${height}" fill="#11131a"/>`);

    parts.push(
      `<text x="${margin}" y="${margin + 13}" font-family="Noto Sans" font-size="11" fill="#c8cbd6">${
        ListenStripBuilder.escape(`listen ${input.label} · revision ${input.revision} · plan ${input.planHash.slice(0, 8)} · frames ${input.fromFrame}–${input.toFrame}`)
      }</text>`,
    );

    if (panels.pianoroll !== null) {
      ListenStripBuilder.pianoRoll(parts, input, spans, margin, width - margin, panels.pianoroll.top, panels.pianoroll.bottom);
    }

    if (panels.waveform !== null) {
      ListenStripBuilder.waveform(parts, input, margin, width - margin, panels.waveform.top, panels.waveform.bottom);
    }

    if (panels.spectrogram !== null) {
      ListenStripBuilder.spectrogram(parts, input, margin, width - margin, panels.spectrogram.top, panels.spectrogram.bottom);
    }

    parts.push(
      `<text x="${margin}" y="${height - 4}" font-family="Noto Sans" font-size="10" fill="#8f93a3">${
        ListenStripBuilder.escape(input.analysis === null ? "no audio analysis (dev:web): score-only view" : `${input.analysis.method} · ${input.analysis.frames} frames`)
      }</text>`,
    );

    parts.push("</svg>");

    return parts.join("");
  }

  private static panels(
    view: ListenView,
    top: number,
    bottom: number,
  ): { pianoroll: { top: number; bottom: number } | null; waveform: { top: number; bottom: number } | null; spectrogram: { top: number; bottom: number } | null }
  {
    const full = { top, bottom };

    if (view === "pianoroll") {
      return { pianoroll: { top, bottom: bottom - LABEL_LANE }, waveform: null, spectrogram: null };
    }

    if (view === "waveform") {
      return { pianoroll: null, waveform: full, spectrogram: null };
    }

    if (view === "spectrogram") {
      return { pianoroll: null, waveform: null, spectrogram: full };
    }

    const total = bottom - top;
    const rollBottom = top + Math.round(total * 0.5);
    const waveformTop = rollBottom + LABEL_LANE;
    const waveformBottom = waveformTop + Math.round(total * 0.12);

    return {
      pianoroll: { top, bottom: rollBottom },
      waveform: { top: waveformTop, bottom: waveformBottom },
      spectrogram: { top: waveformBottom + 4, bottom },
    };
  }

  private static pianoRoll(parts: string[], input: ListenStripInput, spans: readonly NoteSpan[], left: number, right: number, top: number, bottom: number): void
  {
    const frameSpan = input.toFrame - input.fromFrame;
    const pitches = spans.map((span) => span.pitch);
    const lowPitch = pitches.length === 0 ? 36 : Math.min(...pitches) - 2;
    const highPitch = pitches.length === 0 ? 84 : Math.max(...pitches) + 2;
    const pitchSpan = Math.max(6, highPitch - lowPitch);
    const x = (frame: number): number => left + (frame - input.fromFrame) / frameSpan * (right - left);
    const y = (pitch: number): number => bottom - (pitch - lowPitch) / pitchSpan * (bottom - top);
    const trackIndex = new Map<string, number>();

    for (const track of [...new Set(spans.map((span) => span.track))]) {
      trackIndex.set(track, trackIndex.size);
    }

    parts.push(`<rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="#171a23" stroke="#272b38"/>`);

    const barTicks = Math.max(1, input.score.header.meterNum * input.performed.ticksPerQuarter);
    const lastBar = Math.ceil(input.framesAt(input.performed.durationTicks) / Math.max(1, input.framesAt(barTicks)));

    const gridBars: Array<{ bar: number; frame: number }> = [];

    for (let bar = 0; bar <= lastBar + 1; bar += 1) {
      const frame = input.framesAt(bar * barTicks);

      if (frame > input.toFrame) {
        break;
      }

      if (frame >= input.fromFrame) {
        gridBars.push({ bar: bar + 1, frame });
        parts.push(`<line x1="${x(frame).toFixed(1)}" y1="${top}" x2="${x(frame).toFixed(1)}" y2="${bottom}" stroke="#222634"/>`);
      }
    }

    const barStep = Math.max(1, Math.ceil(gridBars.length / MAX_BAR_LABELS));

    for (const [index, grid] of gridBars.entries()) {
      if (index % barStep === 0 && grid.frame < input.toFrame) {
        parts.push(`<text x="${(x(grid.frame) + 2).toFixed(1)}" y="${top + 11}" font-family="Noto Sans" font-size="10" fill="#8f93a3">${grid.bar}</text>`);
      }
    }

    const drawn = new Set<string>();

    for (const span of spans) {
      const color = TRACK_COLORS[(trackIndex.get(span.track) ?? 0) % TRACK_COLORS.length]!;
      const rect = `<rect x="${x(span.from).toFixed(1)}" y="${(y(span.pitch) - 2).toFixed(1)}" width="${Math.max(1, x(span.to) - x(span.from)).toFixed(1)}" height="4" rx="1" fill="${color}"/>`;

      if (!drawn.has(rect)) {
        drawn.add(rect);
        parts.push(rect);
      }
    }

    for (const [markerIndex, marker] of input.performed.markers.entries()) {
      const startFrame = input.framesAt(marker.startTick);
      const nextMarker = input.performed.markers[markerIndex + 1] ?? null;
      const endFrame = nextMarker === null ? input.toFrame : input.framesAt(nextMarker.startTick);
      const visibleFrom = Math.max(startFrame, input.fromFrame);
      const visibleTo = Math.min(endFrame, input.toFrame);

      if (visibleTo <= visibleFrom) {
        continue;
      }

      const label = `${marker.section}${marker.occurrence > 1 ? `#${marker.occurrence}` : ""}${marker.variant === null ? "" : `/${marker.variant}`}`;
      const chords = input.score.chords.find((line) => line.section === marker.section && (line.variant ?? null) === (marker.variant ?? null));
      const symbolCount = chords?.symbols.length ?? 0;

      parts.push(`<text x="${(x(visibleFrom) + 2).toFixed(1)}" y="${(bottom + 11).toFixed(1)}" font-family="Noto Sans" font-size="10" fill="#b4b8c8">${ListenStripBuilder.escape(label)}</text>`);

      if (symbolCount > 0) {
        const barTicksLocal = Math.max(1, input.score.header.meterNum * input.performed.ticksPerQuarter);

        for (let index = 0; index < 64; index += 1) {
          const barStart = input.framesAt(marker.startTick + index * barTicksLocal);

          if (barStart >= visibleTo) {
            break;
          }

          const symbol = chords?.symbols[index % symbolCount] ?? "";

          if (symbol !== "" && barStart >= input.fromFrame) {
            parts.push(`<text x="${(x(barStart) + 2).toFixed(1)}" y="${(bottom + 22).toFixed(1)}" font-family="Noto Sans" font-size="10" fill="#8f93a3">${ListenStripBuilder.escape(symbol)}</text>`);
          }
        }
      }
    }
  }

  private static waveform(parts: string[], input: ListenStripInput, left: number, right: number, top: number, bottom: number): void
  {
    parts.push(`<rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="#151821" stroke="#272b38"/>`);

    if (input.analysis === null) {
      return;
    }

    const waveform = input.analysis.waveform;
    const columns = Math.floor(waveform.length / 2);
    const middle = (top + bottom) / 2;
    const half = (bottom - top) / 2 - 1;
    const points: string[] = [];

    for (let column = 0; column < columns; column += 1) {
      const min = waveform[column * 2] ?? 0;
      const max = waveform[column * 2 + 1] ?? 0;
      const x = left + column / Math.max(1, columns - 1) * (right - left);

      points.push(`${x.toFixed(1)},${(middle - max * half).toFixed(1)}`);
      points.push(`${x.toFixed(1)},${(middle - min * half).toFixed(1)}`);
    }

    parts.push(`<polyline points="${points.join(" ")}" fill="none" stroke="#5ad39a" stroke-width="0.8"/>`);
  }

  private static spectrogram(parts: string[], input: ListenStripInput, left: number, right: number, top: number, bottom: number): void
  {
    parts.push(`<rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="#0d0f15" stroke="#272b38"/>`);

    if (input.analysis === null) {
      return;
    }

    parts.push(
      `<image x="${left + 1}" y="${top + 1}" width="${right - left - 2}" height="${
        bottom - top - 2
      }" preserveAspectRatio="none" xlink:href="data:image/png;base64,${input.analysis.spectrogramPngBase64}"/>`,
    );
  }

  private static escape(text: string): string
  {
    return text
      .replace(/&/gu, "&amp;")
      .replace(/</gu, "&lt;")
      .replace(/>/gu, "&gt;")
      .replace(/"/gu, "&quot;");
  }
}
