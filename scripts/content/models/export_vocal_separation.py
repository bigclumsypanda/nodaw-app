# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "torch==2.14.1",
#   "onnx==1.23.2",
#   "onnxscript==0.7.2",
#   "onnxruntime==1.30.0",
#   "numpy==2.3.5",
#   "einops==0.8.1",
#   "rotary-embedding-torch==0.9.1",
#   "beartype==0.23.0",
#   "librosa==1.0.0",
#   "pyyaml==6.0.3",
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
# ///
"""ONNX export of Kimberley Jensen's Mel-Band RoFormer vocals (MIT) on ZFTurbo's MelBandRoformer (MIT)."""

import hashlib
import json
import math
import pathlib
import shutil
import sys

import numpy as np
import onnx
import onnxruntime as ort
import requests
import torch
import yaml
from einops import rearrange, repeat
from onnx import helper, numpy_helper

ZFTURBO = "https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/84b1eac0887756b4f1a9d7a1ff49105939749ed2"
SOURCES = {
    "mel_band_roformer.py": (f"{ZFTURBO}/models/bs_roformer/mel_band_roformer.py", "3b4a57ab268933900172e05fb76dd9e8acc1eb770c745d583a4e42b94b79ec15"),
    "attend.py": (f"{ZFTURBO}/models/bs_roformer/attend.py", "c7abbc40a3fd20ff7f6001fa9f8ee9ad5df6452272712a5e719b8f8468bf2223"),
    "config.yaml": (f"{ZFTURBO}/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml", "f63f38eb1e6e40a7db0dade714a5ae257555dd8748f4e774eae8679275a81926"),
    "MelBandRoformer.ckpt": (
        "https://huggingface.co/KimberleyJSN/melbandroformer/resolve/ac9b0614ab3cd7f77219e18ba494dfd93956c348/MelBandRoformer.ckpt",
        "87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e",
    ),
}
# Mel bands per time-attention pass; all 60 at once needs gigabytes.
BAND_GROUP = 2
SI_SDR_TOLERANCE_DB = 0.05
MIN_PATH_AGREEMENT_DB = 40.0


def download(cache: pathlib.Path, name: str) -> pathlib.Path:
    url, sha256 = SOURCES[name]
    target = cache / name

    if not target.exists() or hashlib.sha256(target.read_bytes()).hexdigest() != sha256:
        with requests.get(url, timeout=600, stream=True) as response:
            response.raise_for_status()

            with target.open("wb") as file:
                for block in response.iter_content(1 << 20):
                    file.write(block)

    actual = hashlib.sha256(target.read_bytes()).hexdigest()

    if actual != sha256:
        raise SystemExit(f"{url}: sha256 {actual}, expected {sha256}")

    return target


def load_model(cache: pathlib.Path):
    package = cache / "models" / "bs_roformer"
    package.mkdir(parents=True, exist_ok=True)

    for module in ["mel_band_roformer.py", "attend.py"]:
        (package / module).write_bytes(download(cache, module).read_bytes())

    (cache / "models" / "__init__.py").write_text("")
    (package / "__init__.py").write_text("")
    sys.path.insert(0, str(cache))

    from models.bs_roformer.mel_band_roformer import MelBandRoformer

    class Loader(yaml.SafeLoader):
        pass

    Loader.add_constructor("tag:yaml.org,2002:python/tuple", lambda loader, node: tuple(loader.construct_sequence(node)))
    config = yaml.load(download(cache, "config.yaml").read_text(), Loader=Loader)
    options = dict(config["model"])
    options["flash_attn"] = False
    model = MelBandRoformer(**options).eval()
    state = torch.load(download(cache, "MelBandRoformer.ckpt"), map_location="cpu", weights_only=False)
    model.load_state_dict(state, strict=True)

    return model, config


class MaskCore(torch.nn.Module):
    """`MelBandRoformer.forward` between the STFT and the masked spectrum."""

    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, stft):
        model = self.model
        x = rearrange(stft[:, model.freq_indices], "b f t c -> b t (f c)")
        x = model.band_split(x)

        for time_transformer, freq_transformer in model.layers:
            x = rearrange(x, "b t f d -> b f t d")
            batch, bands, frames, dim = x.shape
            groups = [time_transformer(x[:, start : start + BAND_GROUP].reshape(-1, frames, dim)).reshape(batch, -1, frames, dim) for start in range(0, bands, BAND_GROUP)]
            x = rearrange(torch.cat(groups, dim=1), "b f t d -> b t f d")
            batch, frames, bands, dim = x.shape
            x = freq_transformer(x.reshape(batch * frames, bands, dim)).reshape(batch, frames, bands, dim)

        mask = rearrange(model.mask_estimators[0](x), "b t (f c) -> b f t c", c=2)
        indices = repeat(model.freq_indices, "f -> b f t c", b=1, t=stft.shape[2], c=2)
        summed = torch.zeros_like(stft).scatter_add_(1, indices, mask)
        denominator = repeat(model.num_bands_per_freq, "f -> (f r) 1 1", r=2)

        return summed / denominator.clamp(min=1e-8)


def fp16_storage(path: pathlib.Path) -> None:
    model = onnx.load(str(path))
    graph = model.graph
    casts = []

    for initializer in list(graph.initializer):
        if initializer.data_type != onnx.TensorProto.FLOAT or np.prod(initializer.dims) < 1024:
            continue

        values = numpy_helper.to_array(initializer).astype(np.float16)
        stored = f"{initializer.name}__fp16"
        graph.initializer.remove(initializer)
        graph.initializer.append(numpy_helper.from_array(values, stored))
        casts.append(helper.make_node("Cast", [stored], [initializer.name], to=onnx.TensorProto.FLOAT))

    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.save(model, str(path))


def stft(signal: np.ndarray, n_fft: int, hop: int) -> np.ndarray:
    """`torch.stft(center=True, pad_mode="reflect", normalized=False)` with a periodic Hann window: frames × bins."""
    padded = np.pad(signal, (n_fft // 2, n_fft // 2), mode="reflect")
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n_fft) / n_fft)
    frames = 1 + (padded.size - n_fft) // hop

    return np.stack([np.fft.rfft(padded[frame * hop : frame * hop + n_fft] * window) for frame in range(frames)])


def istft(spectrum: np.ndarray, n_fft: int, hop: int, length: int) -> np.ndarray:
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n_fft) / n_fft)
    total = n_fft + hop * (spectrum.shape[0] - 1)
    out = np.zeros(total)
    envelope = np.zeros(total)

    for frame in range(spectrum.shape[0]):
        out[frame * hop : frame * hop + n_fft] += np.fft.irfft(spectrum[frame], n=n_fft) * window
        envelope[frame * hop : frame * hop + n_fft] += window**2

    out = out[n_fft // 2 : n_fft // 2 + length]
    envelope = envelope[n_fft // 2 : n_fft // 2 + length]

    return out / np.where(envelope > 1e-11, envelope, 1.0)


def chunk_vocals(session: ort.InferenceSession, chunk: np.ndarray, n_fft: int, hop: int) -> np.ndarray:
    spectra = [stft(channel, n_fft, hop) for channel in chunk]
    frames, bins = spectra[0].shape
    packed = np.empty((1, 2 * bins, frames, 2), dtype=np.float32)

    for channel, spectrum in enumerate(spectra):
        packed[0, channel::2, :, 0] = spectrum.T.real
        packed[0, channel::2, :, 1] = spectrum.T.imag

    mask = session.run(None, {"stft": packed})[0][0]
    out = []

    for channel, spectrum in enumerate(spectra):
        complex_mask = mask[channel::2, :, 0] + 1j * mask[channel::2, :, 1]
        masked = spectrum * complex_mask.T
        masked[:, 0] = 0

        out.append(istft(masked, n_fft, hop, chunk.shape[-1]))

    return np.stack(out)


def separate_like_rust(session: ort.InferenceSession, mix: np.ndarray, config: dict, model_fn=None) -> np.ndarray:
    """Mirrors `utils.model_utils.demix` (generic mode, batch of one) as the Rust path runs it."""
    chunk_size = config["audio"]["chunk_size"]
    step = chunk_size // config["inference"]["num_overlap"]
    fade = chunk_size // 10
    border = chunk_size - step
    length = mix.shape[-1]
    padded = np.pad(mix, ((0, 0), (border, border)), mode="reflect") if length > 2 * border else mix
    total = padded.shape[-1]
    result = np.zeros_like(padded, dtype=np.float64)
    counter = np.zeros(total)
    window = np.ones(chunk_size)
    window[:fade] = np.linspace(0, 1, fade)
    window[-fade:] = np.linspace(1, 0, fade)
    n_fft, hop = config["model"]["stft_n_fft"], config["model"]["stft_hop_length"]
    start = 0

    while start < total:
        part = padded[:, start : start + chunk_size]
        part_length = part.shape[-1]
        mode = "reflect" if part_length > chunk_size // 2 else "constant"
        part = np.pad(part, ((0, 0), (0, chunk_size - part_length)), mode=mode)
        estimate = model_fn(part) if model_fn is not None else chunk_vocals(session, part, n_fft, hop)
        chunk_window = window.copy()

        if start == 0:
            chunk_window[:fade] = 1
        elif start + step >= total:
            chunk_window[-fade:] = 1

        result[:, start : start + part_length] += estimate[:, :part_length] * chunk_window[:part_length]
        counter[start : start + part_length] += chunk_window[:part_length]
        start += step

    estimated = result / counter

    return estimated[:, border:-border] if length > 2 * border else estimated


def synthetic_clip(seconds: float, seed: int) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    rate = 44100
    time = np.arange(int(seconds * rate)) / rate
    pitch = 220 * 2 ** ((np.floor(time / 0.5) % 5 + 2 * seed) / 12) * (1 + 0.012 * np.sin(2 * np.pi * 5.5 * time))
    phase = 2 * np.pi * np.cumsum(pitch) / rate
    voice = sum((0.3 / harmonic) * (1.5 if 3 <= harmonic <= 5 else 1.0) * np.sin(harmonic * phase) for harmonic in range(1, 12))
    voice *= 0.5 + 0.5 * (np.mod(time, 2.0) < 1.6)
    chords = sum(0.08 * np.sin(2 * np.pi * frequency * time) for frequency in (130.8, 164.8, 196.0, 261.6))
    drums = rng.standard_normal(time.size) * np.exp(-np.mod(time, 0.25) * 40) * 0.15
    accompaniment = chords + drums

    return np.stack([voice, voice * 0.95]).astype(np.float32), np.stack([accompaniment, np.roll(accompaniment, 29)]).astype(np.float32)


def si_sdr(estimate: np.ndarray, reference: np.ndarray) -> float:
    estimate, reference = estimate.reshape(-1), reference.reshape(-1)
    target = np.dot(estimate, reference) / max(np.dot(reference, reference), 1e-12) * reference
    noise = estimate - target

    return 10 * math.log10(max(np.dot(target, target), 1e-12) / max(np.dot(noise, noise), 1e-12))


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: export_vocal_separation.py <out dir>")

    out = pathlib.Path(sys.argv[1])
    cache = out / ".downloads"
    out.mkdir(parents=True, exist_ok=True)
    cache.mkdir(exist_ok=True)
    torch.set_num_threads(8)

    model, config = load_model(cache)
    chunk_size = config["audio"]["chunk_size"]
    probe = torch.from_numpy(np.random.default_rng(0).standard_normal((2, chunk_size)).astype(np.float32) * 0.1)
    window = torch.hann_window(config["model"]["stft_win_length"])
    spectrum = torch.stft(probe, n_fft=config["model"]["stft_n_fft"], hop_length=config["model"]["stft_hop_length"], window=window, normalized=False, return_complex=True)
    spectrum = rearrange(torch.view_as_real(spectrum).unsqueeze(0), "b s f t c -> b (f s) t c")
    target = out / "mel-roformer-vocals.onnx"

    with torch.no_grad():
        torch.onnx.export(MaskCore(model).eval(), (spectrum,), target, input_names=["stft"], output_names=["mask"], opset_version=17, dynamo=False)

    fp16_storage(target)

    options = ort.SessionOptions()
    options.intra_op_num_threads = 8
    options.enable_cpu_mem_arena = False
    session = ort.InferenceSession(str(target), options, providers=["CPUExecutionProvider"])

    def torch_chunk(part: np.ndarray) -> np.ndarray:
        with torch.no_grad():
            return model(torch.from_numpy(part)[None]).numpy()[0]

    for seed in range(3):
        voice, accompaniment = synthetic_clip(12.0, seed)
        mix = voice + accompaniment
        expected = separate_like_rust(session, mix, config, torch_chunk)
        actual = separate_like_rust(session, mix, config)
        torch_db, onnx_db, agreement = si_sdr(expected, voice), si_sdr(actual, voice), si_sdr(actual, expected)
        print(f"[vocal-separation] clip {seed}: SI-SDR PyTorch {torch_db:.3f} dB, ONNX path {onnx_db:.3f} dB, paths agree to {agreement:.1f} dB")

        # A synthetic voice the model does not take for one has no meaningful SI-SDR; path agreement still counts.
        if (torch_db > 0 and abs(torch_db - onnx_db) > SI_SDR_TOLERANCE_DB) or agreement < MIN_PATH_AGREEMENT_DB:
            raise SystemExit(f"mel-roformer-vocals.onnx: the ONNX path differs from PyTorch on clip {seed}")

    (out / "mel-roformer-vocals.json").write_text(json.dumps({
        "sampleRate": config["audio"]["sample_rate"],
        "chunkSize": chunk_size,
        "numOverlap": config["inference"]["num_overlap"],
        "nFft": config["model"]["stft_n_fft"],
        "hopLength": config["model"]["stft_hop_length"],
        "winLength": config["model"]["stft_win_length"],
        "zeroDc": True,
    }, indent=1) + "\n")
    shutil.rmtree(cache)
    (out / ".complete").write_text("")
    print(f"[vocal-separation] exported to {out}")


if __name__ == "__main__":
    main()
