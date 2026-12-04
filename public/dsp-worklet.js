// AudioWorkletGlobalScope lacks TextEncoder/TextDecoder in some browsers; plan JSON may carry non-ASCII names.
function encodeUtf8(text)
{
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text);
  }

  const bytes = [];

  for (const character of text) {
    const code = character.codePointAt(0);

    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }

  return Uint8Array.from(bytes);
}

function decodeUtf8(bytes)
{
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder().decode(bytes);
  }

  let text = "";

  for (let index = 0; index < bytes.length;) {
    const first = bytes[index];

    if (first < 0x80) {
      text += String.fromCharCode(first);
      index += 1;
    } else if (first < 0xe0) {
      text += String.fromCharCode(((first & 0x1f) << 6) | (bytes[index + 1] & 0x3f));
      index += 2;
    } else if (first < 0xf0) {
      text += String.fromCharCode(((first & 0x0f) << 12) | ((bytes[index + 1] & 0x3f) << 6) | (bytes[index + 2] & 0x3f));
      index += 3;
    } else {
      const code = ((first & 0x07) << 18) | ((bytes[index + 1] & 0x3f) << 12) | ((bytes[index + 2] & 0x3f) << 6) | (bytes[index + 3] & 0x3f);

      text += String.fromCodePoint(code);
      index += 4;
    }
  }

  return text;
}

const END_TAIL_FRAMES = 48_000 * 2;

class NoDawEngineProcessor extends AudioWorkletProcessor
{
  constructor()
  {
    super();
    this.exports = null;
    this.outPointer = 0;
    this.playing = false;
    this.loop = null;
    this.durationFrames = 0;
    this.quanta = 0;
    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  handleMessage(message)
  {
    try {
      this.dispatch(message);
    } catch (error) {
      this.port.postMessage({ type: "error", message: `worklet message failed: ${String(error)}` });
    }
  }

  dispatch(message)
  {
    if (message !== null && typeof message === "object" && message.type === "wasm") {
      void this.instantiate(message.bytes);

      return;
    }

    if (this.exports === null) {
      return;
    }

    switch (message?.type) {
      case "plan":
        this.callJson("engine_load_plan", message.json);
        this.durationFrames = Number(JSON.parse(message.json).durationFrames) || 0;
        break;

      case "soundfont":
        this.registerBytes("engine_register_soundfont", message.path, new Uint8Array(message.bytes));
        break;

      case "packFile":
        if (message.path.startsWith("@project/amps/")) {
          this.registerBytes("engine_register_amp", message.path, new Uint8Array(message.bytes));
        } else if (message.path.startsWith("@project/cabs/")) {
          this.registerBytes("engine_register_cab", message.path, new Uint8Array(message.bytes), 1);
        } else {
          this.registerBytes("engine_register_pack_file", message.path, new Uint8Array(message.bytes));
        }

        break;

      case "diff":
        this.callJson("engine_apply_diff", message.json);
        this.trackTimeline(JSON.parse(message.json));
        break;

      case "play":
        this.playing = true;
        break;

      case "pause":
        this.playing = false;
        break;

      case "stop":
        this.playing = false;
        this.seek(0);
        break;

      case "seek":
        this.seek(message.frame);
        break;

      case "loop":
        this.loop = message.range;
        break;

      case "ping":
        this.port.postMessage({ type: "pong", ready: true, playing: this.playing, frame: this.frame() });
        break;
    }
  }

  trackTimeline(diff)
  {
    if (diff?.kind === "setTimeline") {
      this.durationFrames = Number(diff.durationFrames) || 0;
    }
  }

  stopAtSongEnd()
  {
    if (this.loop !== null || this.frame() < this.durationFrames + END_TAIL_FRAMES) {
      return;
    }

    this.playing = false;
    this.seek(0);
  }

  async instantiate(bytes)
  {
    try {
      const { instance } = await WebAssembly.instantiate(bytes, {});

      this.exports = instance.exports;
      this.outPointer = this.exports.engine_alloc(512 * 2 * 4);
      this.port.postMessage({ type: "ready", planVersion: this.exports.plan_version() });
    } catch (error) {
      this.port.postMessage({ type: "error", message: `wasm instantiate failed: ${String(error)}` });
    }
  }

  callJson(functionName, json)
  {
    const bytes = encodeUtf8(json);
    const pointer = this.exports.engine_alloc(bytes.length);

    new Uint8Array(this.exports.memory.buffer, pointer, bytes.length).set(bytes);

    const result = this.exports[functionName](pointer, bytes.length);

    this.exports.engine_free(pointer, bytes.length);

    if (result !== 0) {
      this.postEngineError();
    }
  }

  registerBytes(functionName, path, bytes, ...extra)
  {
    const pathBytes = encodeUtf8(path);
    const pathPointer = this.exports.engine_alloc(pathBytes.length);
    const dataPointer = this.exports.engine_alloc(bytes.length);

    new Uint8Array(this.exports.memory.buffer, pathPointer, pathBytes.length).set(pathBytes);
    new Uint8Array(this.exports.memory.buffer, dataPointer, bytes.length).set(bytes);

    const result = this.exports[functionName](pathPointer, pathBytes.length, dataPointer, bytes.length, ...extra);

    this.exports.engine_free(pathPointer, pathBytes.length);
    this.exports.engine_free(dataPointer, bytes.length);

    if (result !== 0) {
      this.postEngineError();
    }
  }

  postEngineError()
  {
    const pointer = this.exports.engine_last_error_ptr();
    const length = this.exports.engine_last_error_len();
    const bytes = new Uint8Array(this.exports.memory.buffer, pointer, length).slice();

    this.port.postMessage({ type: "error", message: decodeUtf8(bytes) });
  }

  frame()
  {
    const low = this.exports.engine_frame_lo() >>> 0;
    const high = this.exports.engine_frame_hi() >>> 0;

    return high * 4_294_967_296 + low;
  }

  seek(frame)
  {
    const value = Math.max(0, Math.floor(frame));

    this.exports.engine_seek(value % 4_294_967_296, Math.floor(value / 4_294_967_296) >>> 0);
  }

  process(inputs, outputs)
  {
    const output = outputs[0];

    if (output === undefined || output.length === 0) {
      return true;
    }

    const left = output[0];
    const right = output[1] ?? left;
    const frames = left.length;

    if (this.exports === null) {
      left.fill(0);
      right.fill(0);

      return true;
    }

    if (this.playing) {
      if (this.loop !== null && this.frame() >= this.loop.end) {
        this.seek(this.loop.start);
      }

      if (this.exports.engine_render(this.outPointer, frames) !== 0) {
        this.postEngineError();
        left.fill(0);
        right.fill(0);

        return true;
      }

      const view = new Float32Array(this.exports.memory.buffer, this.outPointer, frames * 2);

      for (let index = 0; index < frames; index += 1) {
        left[index] = view[index * 2];
        right[index] = view[index * 2 + 1];
      }

      this.stopAtSongEnd();
    } else {
      left.fill(0);
      right.fill(0);
    }

    this.quanta += 1;

    if (this.quanta % 8 === 0) {
      this.postTelemetry();
    }

    return true;
  }

  postTelemetry()
  {
    const pointer = this.exports.engine_meters_ptr();
    const length = this.exports.engine_meters_len();
    const meters = [];

    if (pointer !== 0 && length > 0) {
      const view = new Float32Array(this.exports.memory.buffer, pointer, length);

      for (let index = 0; index < length; index += 1) {
        meters.push(view[index]);
      }
    }

    this.port.postMessage({ type: "telemetry", frame: this.frame(), playing: this.playing, meters });
  }
}

registerProcessor("nodaw-engine", NoDawEngineProcessor);
