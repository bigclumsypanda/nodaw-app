# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "torch==2.14.1",
#   "torchaudio==2.11.0",
#   "onnx==1.23.2",
#   "onnxscript==0.7.2",
#   "onnxruntime==1.30.0",
#   "numpy==2.3.5",
#   "demucs==4.0.1",
#   "beat-this @ git+https://github.com/CPJKU/beat_this.git@b95c8ab0c58c2d9fcfd40508ae8dffbc05ac4f5c",
#   "rotary-embedding-torch==0.9.1",
#   "soxr==1.0.0",
#   "einops==0.8.1",
#   "basic-pitch==0.4.0",
#   "lv-chordia==1.1.0",
#   "librosa==1.0.0",
#   "pretty-midi==0.2.11",
#   "pydub==0.25.1",
#   "h5py==3.15.1",
#   "requests",
# ]
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
#
# [tool.uv.sources]
# torch = { index = "pytorch-cpu" }
# torchaudio = { index = "pytorch-cpu" }
#
# [tool.uv]
# # basic-pitch pins TensorFlow; NoDAW runs its bundled ONNX model only.
# override-dependencies = ["tensorflow; sys_platform == 'never'", "tensorflow-macos; sys_platform == 'never'", "tflite-runtime; sys_platform == 'never'", "coremltools; sys_platform == 'never'"]
# ///
"""ONNX exports of the music-analysis pack, each checked against PyTorch before it is kept."""

import hashlib
import importlib.resources
import json
import math
import pathlib
import shutil
import sys

import numpy as np
import onnxruntime as ort
import requests
import torch
import torch.nn.functional as F

HTDEMUCS_URL = "https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/955717e8-8726e21a.th"
HTDEMUCS_SHA256 = "8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4"
BEAT_THIS_URL = "https://cloud.cp.jku.at/public.php/dav/files/7ik4RrBKTS273gp/final0.ckpt"
BEAT_THIS_SHA256 = "8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331"
BASIC_PITCH_SHA256 = "2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec"
SEGMENT_OVERLAP = 0.25
SI_SDR_TOLERANCE_DB = 0.05
# Frames per Beat This! chunk, as `split_predict_aggregate(chunk_size=1500)`.
BEAT_THIS_CHUNK = 1500
MIN_PATH_AGREEMENT_DB = 50.0


def download(url: str, sha256: str, target: pathlib.Path) -> pathlib.Path:
    if not target.exists() or digest(target) != sha256:
        response = requests.get(url, timeout=600)
        response.raise_for_status()
        target.write_bytes(response.content)

    actual = digest(target)

    if actual != sha256:
        raise SystemExit(f"{url}: sha256 {actual}, expected {sha256}")

    return target


def digest(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class DemucsCore(torch.nn.Module):
    """`HTDemucs.forward` between `_magnitude` and `_mask`, without complex tensors (the STFT runs in Rust)."""

    def __init__(self, model):
        super().__init__()
        self.model = model
        self.length = int(model.segment * model.samplerate)

    def forward(self, mix, spec):
        model = self.model
        x = spec
        batch, _, bins, frames = x.shape
        mean = x.mean(dim=(1, 2, 3), keepdim=True)
        std = x.std(dim=(1, 2, 3), keepdim=True)
        x = (x - mean) / (1e-5 + std)
        xt = mix
        meant = xt.mean(dim=(1, 2), keepdim=True)
        stdt = xt.std(dim=(1, 2), keepdim=True)
        xt = (xt - meant) / (1e-5 + stdt)
        saved, saved_t, lengths, lengths_t = [], [], [], []

        for index, encode in enumerate(model.encoder):
            lengths.append(x.shape[-1])
            inject = None

            if index < len(model.tencoder):
                lengths_t.append(xt.shape[-1])
                tencode = model.tencoder[index]
                xt = tencode(xt)

                if not tencode.empty:
                    saved_t.append(xt)
                else:
                    inject = xt

            x = encode(x, inject)

            if index == 0 and model.freq_emb is not None:
                positions = torch.arange(x.shape[-2], device=x.device)
                embedding = model.freq_emb(positions).t()[None, :, :, None].expand_as(x)
                x = x + model.freq_emb_scale * embedding

            saved.append(x)

        if model.crosstransformer:
            if model.bottom_channels:
                b, c, f, t = x.shape
                x = model.channel_upsampler(x.reshape(b, c, f * t)).reshape(b, -1, f, t)
                xt = model.channel_upsampler_t(xt)

            x, xt = model.crosstransformer(x, xt)

            if model.bottom_channels:
                x = model.channel_downsampler(x.reshape(b, -1, f * t)).reshape(b, -1, f, t)
                xt = model.channel_downsampler_t(xt)

        for index, decode in enumerate(model.decoder):
            x, pre = decode(x, saved.pop(-1), lengths.pop(-1))
            offset = model.depth - len(model.tdecoder)

            if index >= offset:
                tdecode = model.tdecoder[index - offset]
                length_t = lengths_t.pop(-1)

                if tdecode.empty:
                    xt, _ = tdecode(pre[:, :, 0], None, length_t)
                else:
                    xt, _ = tdecode(xt, saved_t.pop(-1), length_t)

        sources = len(model.sources)
        x = x.view(batch, sources, -1, bins, frames) * std[:, None] + mean[:, None]
        xt = xt.view(batch, sources, -1, self.length) * stdt[:, None] + meant[:, None]

        return x, xt


def stft(signal: np.ndarray, n_fft: int, hop: int) -> np.ndarray:
    """`torch.stft(center=True, pad_mode="reflect", normalized=True)` with a periodic Hann window, rows = frames."""
    padded = np.pad(signal, (n_fft // 2, n_fft // 2), mode="reflect")
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n_fft) / n_fft)
    frames = 1 + (padded.size - n_fft) // hop
    out = np.empty((frames, n_fft // 2 + 1), dtype=np.complex128)

    for frame in range(frames):
        out[frame] = np.fft.rfft(padded[frame * hop : frame * hop + n_fft] * window) / math.sqrt(n_fft)

    return out


def istft(spectrum: np.ndarray, n_fft: int, hop: int, length: int) -> np.ndarray:
    """`torch.istft(center=True, normalized=True, length=...)` with a periodic Hann window."""
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n_fft) / n_fft)
    frames = spectrum.shape[0]
    total = n_fft + hop * (frames - 1)
    out = np.zeros(total)
    envelope = np.zeros(total)

    for frame in range(frames):
        chunk = np.fft.irfft(spectrum[frame] * math.sqrt(n_fft), n=n_fft) * window
        out[frame * hop : frame * hop + n_fft] += chunk
        envelope[frame * hop : frame * hop + n_fft] += window**2

    start = n_fft // 2
    out = out[start : start + length]
    envelope = envelope[start : start + length]

    return out / np.where(envelope > 1e-11, envelope, 1.0)


def demucs_spec(mix: np.ndarray, n_fft: int, hop: int) -> np.ndarray:
    """`HTDemucs._spec` + `_magnitude` (CaC): [channels * 2, bins, frames]."""
    length = mix.shape[-1]
    frames = math.ceil(length / hop)
    pad = hop // 2 * 3
    channels = []

    for channel in mix:
        padded = np.pad(channel, (pad, pad + frames * hop - length), mode="reflect")
        channels.append(stft(padded, n_fft, hop)[2 : 2 + frames, :-1].T)

    spec = np.empty((len(channels) * 2, n_fft // 2, frames), dtype=np.float32)

    for index, channel in enumerate(channels):
        spec[2 * index] = channel.real
        spec[2 * index + 1] = channel.imag

    return spec


def demucs_ispec(spec: np.ndarray, n_fft: int, hop: int, length: int) -> np.ndarray:
    """`HTDemucs._mask` (CaC) + `_ispec` for one source: [channels, length]."""
    pad = hop // 2 * 3
    padded_length = hop * math.ceil(length / hop) + 2 * pad
    out = []

    for channel in range(spec.shape[0] // 2):
        complex_spec = spec[2 * channel] + 1j * spec[2 * channel + 1]
        complex_spec = np.pad(complex_spec, ((0, 1), (2, 2)))
        out.append(istft(complex_spec.T, n_fft, hop, padded_length)[pad : pad + length])

    return np.stack(out)


def separate_like_rust(session: ort.InferenceSession, model, mix: np.ndarray) -> np.ndarray:
    """Mirrors the Rust pipeline: global normalization, 7.8 s segments, 25 % overlap, linear weights, no random shift."""
    reference = mix.mean(axis=0)
    mean, std = reference.mean(), reference.std()
    mix = (mix - mean) / std
    segment = int(model.segment * model.samplerate)
    stride = int((1 - SEGMENT_OVERLAP) * segment)
    length = mix.shape[-1]
    weight = np.concatenate([np.arange(1, segment // 2 + 1), np.arange(segment - segment // 2, 0, -1)]).astype(np.float64)
    weight /= weight.max()
    out = np.zeros((len(model.sources), mix.shape[0], length))
    total = np.zeros(length)

    for offset in range(0, length, stride):
        chunk_length = min(segment, length - offset)
        start = offset - (segment - chunk_length) // 2
        padded = np.zeros((mix.shape[0], segment), dtype=np.float32)
        lo, hi = max(0, start), min(length, start + segment)
        padded[:, lo - start : hi - start] = mix[:, lo:hi]
        spec = demucs_spec(padded, model.nfft, model.hop_length)
        spec_out, time_out = session.run(None, {"mix": padded[None], "spec": spec[None]})
        trim = (segment - chunk_length) // 2

        for source in range(len(model.sources)):
            estimate = demucs_ispec(spec_out[0, source], model.nfft, model.hop_length, segment) + time_out[0, source]
            out[source, :, offset : offset + chunk_length] += weight[:chunk_length] * estimate[:, trim : trim + chunk_length]

        total[offset : offset + chunk_length] += weight[:chunk_length]

    return out / total * std + mean


def synthetic_sources(seconds: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    rate = 44100
    time = np.arange(int(seconds * rate)) / rate
    beat = 60 / (96 + 8 * seed)
    phase = np.mod(time, beat)
    kick = np.sin(2 * np.pi * (50 + 80 * np.exp(-phase * 30)) * phase) * np.exp(-phase * 12)
    hats = rng.standard_normal(time.size) * np.exp(-np.mod(time, beat / 2) * 60) * 0.2
    drums = kick + hats
    roots = np.array([45, 41, 48, 43]) + seed
    bar = (time // (4 * beat)).astype(int) % 4
    bass_freq = 440 * 2 ** ((roots[bar] - 69) / 12)
    bass = 0.4 * np.sin(2 * np.pi * np.cumsum(bass_freq) / rate)
    chord = sum(0.12 * np.sin(2 * np.pi * np.cumsum(bass_freq * 2 * ratio) / rate) for ratio in (2, 2.52, 3))
    vibrato = 1 + 0.01 * np.sin(2 * np.pi * 5.5 * time)
    voice_freq = 440 * 2 ** ((roots[bar] + 24 - 69) / 12) * vibrato
    voice = sum(0.15 / harmonic * np.sin(2 * np.pi * harmonic * np.cumsum(voice_freq) / rate) for harmonic in range(1, 6))
    voice *= (np.mod(time, 8 * beat) < 6 * beat)
    stems = np.stack([drums, bass, chord, voice])

    return np.stack([stems, np.roll(stems, 37, axis=-1) * 0.9], axis=1).astype(np.float32)


def si_sdr(estimate: np.ndarray, reference: np.ndarray) -> float:
    estimate, reference = estimate.reshape(-1), reference.reshape(-1)
    scale = np.dot(estimate, reference) / max(np.dot(reference, reference), 1e-12)
    target = scale * reference
    noise = estimate - target

    return 10 * math.log10(max(np.dot(target, target), 1e-12) / max(np.dot(noise, noise), 1e-12))


def export_demucs(out: pathlib.Path, cache: pathlib.Path) -> None:
    from demucs.apply import apply_model
    from demucs.states import load_model

    package = torch.load(download(HTDEMUCS_URL, HTDEMUCS_SHA256, cache / "htdemucs-955717e8.th"), map_location="cpu", weights_only=False)
    model = load_model(package).eval()
    core = DemucsCore(model).eval()
    segment = core.length
    probe = synthetic_sources(segment / model.samplerate, 0).sum(axis=0)[None]
    spec = demucs_spec(probe[0], model.nfft, model.hop_length)[None]
    target = out / "htdemucs.onnx"

    torch.onnx.export(core, (torch.from_numpy(probe), torch.from_numpy(spec)), target, input_names=["mix", "spec"], output_names=["spec_out", "time_out"], opset_version=17, dynamo=False)

    session = ort.InferenceSession(str(target), providers=["CPUExecutionProvider"])

    for seed in range(3):
        sources = synthetic_sources(12.5, seed)
        mix = sources.sum(axis=0)

        with torch.inference_mode():
            reference = mix.mean(axis=0)
            normalized = (torch.from_numpy(mix) - reference.mean()) / reference.std()
            expected = apply_model(model, normalized[None], shifts=0, split=True, overlap=SEGMENT_OVERLAP)[0].numpy() * reference.std() + reference.mean()

        actual = separate_like_rust(session, model, mix)

        for index, name in enumerate(model.sources):
            torch_db, onnx_db = si_sdr(expected[index], sources[index]), si_sdr(actual[index], sources[index])
            agreement = si_sdr(actual[index], expected[index])
            print(f"[music-analysis] htdemucs clip {seed} {name}: SI-SDR PyTorch {torch_db:.3f} dB, ONNX path {onnx_db:.3f} dB, paths agree to {agreement:.1f} dB")

            # A stem the model leaves nearly silent has no meaningful SI-SDR; path agreement still counts.
            if torch_db > 0 and abs(torch_db - onnx_db) > SI_SDR_TOLERANCE_DB:
                raise SystemExit(f"htdemucs.onnx: {name} SI-SDR differs by {abs(torch_db - onnx_db):.3f} dB")

            if agreement < MIN_PATH_AGREEMENT_DB:
                raise SystemExit(f"htdemucs.onnx: {name} differs from PyTorch ({agreement:.1f} dB SI-SDR)")


class BeatThisExport(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, spect):
        prediction = self.model(spect)

        return prediction["beat"], prediction["downbeat"]


def export_beat_this(out: pathlib.Path, cache: pathlib.Path) -> None:
    import soxr
    from beat_this.inference import load_model
    from beat_this.preprocessing import LogMelSpect

    model = load_model(str(download(BEAT_THIS_URL, BEAT_THIS_SHA256, cache / "beat-this-final0.ckpt")), "cpu").eval()
    wrapper = BeatThisExport(model).eval()
    # Tracing bakes the rotary position table in at the probe's length: probe with the longest chunk Rust passes.
    sources = synthetic_sources(31.0, 1).sum(axis=(0, 1))
    mono = soxr.resample(sources / 2, 44100, 22050).astype(np.float32)
    spect = LogMelSpect()(torch.from_numpy(mono))[None, :BEAT_THIS_CHUNK]
    target = out / "beat-this.onnx"

    torch.onnx.export(wrapper, (spect,), target, input_names=["spect"], output_names=["beat", "downbeat"], dynamic_axes={"spect": {1: "frames"}, "beat": {1: "frames"}, "downbeat": {1: "frames"}}, opset_version=17, dynamo=False)

    session = ort.InferenceSession(str(target), providers=["CPUExecutionProvider"])

    for frames in (BEAT_THIS_CHUNK, 700):
        probe = spect[:, :frames]

        with torch.inference_mode():
            expected = [value.numpy() for value in wrapper(probe)]

        actual = session.run(None, {"spect": probe.numpy()})

        for name, want, got in zip(["beat", "downbeat"], expected, actual):
            check(target, f"{name}, {frames} frames", want, got, 1e-3)


def export_basic_pitch(out: pathlib.Path) -> None:
    import basic_pitch

    source = pathlib.Path(basic_pitch.__file__).parent / "saved_models" / "icassp_2022" / "nmp.onnx"
    target = out / "basic-pitch.onnx"

    if digest(source) != BASIC_PITCH_SHA256:
        raise SystemExit(f"{source}: unexpected sha256 {digest(source)}")

    shutil.copyfile(source, target)
    # The Rust side reads the heads by these names: contour, note, onset.
    names = ["StatefulPartitionedCall:0", "StatefulPartitionedCall:1", "StatefulPartitionedCall:2"]
    outputs = ort.InferenceSession(str(target), providers=["CPUExecutionProvider"]).run(names, {"serving_default_input_2:0": np.zeros((1, 43844, 1), np.float32)})

    if [output.shape for output in outputs] != [(1, 172, 264), (1, 172, 88), (1, 172, 88)]:
        raise SystemExit("basic-pitch.onnx: unexpected output shapes")


class ChordEnsemble(torch.nn.Module):

    def __init__(self, networks):
        super().__init__()
        self.networks = torch.nn.ModuleList(networks)

    def forward(self, cqt):
        frames = cqt.shape[0]
        total = None

        for network in self.networks:
            heads = [F.softmax(head, dim=1) for head in network(cqt.view(1, frames, cqt.shape[1]))]
            total = heads if total is None else [left + right for left, right in zip(total, heads)]

        return tuple(head / len(self.networks) for head in total)


def chord_table() -> dict:
    """`XHMMDecoder.get_chord_tag_obs` as data: per label its triad, bass (+1, shifted as upstream) and extension indices."""
    from lv_chordia.extractors.xhmm_ismir import XHMMDecoder

    with importlib.resources.path("lv_chordia.data", "submission_chord_list.txt") as path:
        decoder = XHMMDecoder(template_file=str(path))

    labels, rows = [], []
    limits = [73, 13, 4, 4, 3, 3]

    for array, name in decoder.known_chord_array:
        if all(array[index] < limits[index] for index in range(6)):
            row = list(array)
            row[1] += 1
            labels.append(name)
            rows.append([int(value) for value in row])

    return {
        "dictionary": "submission",
        "sampleRate": 22050,
        "hopLength": 512,
        "cqt": {"binsPerOctave": 36, "fmin": "F#0", "bins": 288, "sliceStart": 18, "sliceBins": 252},
        "changePenalty": decoder.diff_trans_penalty,
        "labels": labels,
        "components": rows,
    }


def export_chords(out: pathlib.Path) -> None:
    from lv_chordia.chord_recognition import MODEL_NAMES
    from lv_chordia.chordnet_ismir_naive import ChordNet
    from lv_chordia.mir.nn.train import NetworkInterface

    networks = [NetworkInterface(ChordNet(None), name, load_checkpoint=False).net.cpu().eval() for name in MODEL_NAMES]
    ensemble = ChordEnsemble(networks).eval()
    probe = torch.rand(600, 252, generator=torch.Generator().manual_seed(3))
    target = out / "chords.onnx"
    heads = ["triad", "bass", "seventh", "ninth", "eleventh", "thirteenth"]

    with torch.inference_mode():
        expected = [value.numpy() for value in ensemble(probe)]

    torch.onnx.export(ensemble, (probe,), target, input_names=["cqt"], output_names=heads, dynamic_axes={"cqt": {0: "frames"}, **{head: {0: "frames"} for head in heads}}, opset_version=17, dynamo=False)

    actual = ort.InferenceSession(str(target), providers=["CPUExecutionProvider"]).run(None, {"cqt": probe.numpy()})

    for name, want, got in zip(heads, expected, actual):
        check(target, name, want, got, 1e-4)

    (out / "chords.json").write_text(json.dumps(chord_table(), indent=1) + "\n")


def check(path: pathlib.Path, name: str, expected: np.ndarray, actual: np.ndarray, tolerance: float) -> None:
    difference = float(np.abs(expected - actual).max())

    if difference > tolerance:
        raise SystemExit(f"{path.name} ({name}): ONNX differs from PyTorch by {difference}")


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: export_music_analysis.py <out dir>")

    out = pathlib.Path(sys.argv[1])
    cache = out / ".downloads"
    out.mkdir(parents=True, exist_ok=True)
    cache.mkdir(exist_ok=True)
    torch.set_num_threads(max(1, torch.get_num_threads()))

    export_basic_pitch(out)
    export_chords(out)
    export_beat_this(out, cache)
    export_demucs(out, cache)
    shutil.rmtree(cache)
    # Written last: the content build reuses a folder only after every check passed.
    (out / ".complete").write_text("")
    print(f"[music-analysis] exported to {out}")


if __name__ == "__main__":
    main()
