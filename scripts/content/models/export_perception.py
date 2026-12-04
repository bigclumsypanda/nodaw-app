# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "torch==2.14.1",
#   "torchaudio==2.11.0",
#   "transformers==4.57.6",
#   "onnx==1.23.2",
#   "onnxscript==0.7.2",
#   "onnxruntime==1.30.0",
#   "audiobox_aesthetics==0.0.4",
#   "huggingface_hub==0.36.2",
#   "numpy==2.3.5",
#   "requests",
#   "safetensors",
#   "tqdm",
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
# ///
"""ONNX exports of the perception pack; Audiobox stays fp32 (int8 moved its scores by up to 1.8 points)."""

import json
import pathlib
import sys
import tempfile

import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic

AESTHETICS_REVISION = "9b1dd8e5df9af7216e836a98974fe3b82c56ded6"
CLAP_REPOSITORY = "laion/larger_clap_music_and_speech"
CLAP_REVISION = "195c3a3e68faebb3e2088b9a79e79b43ddbda76b"
AXES = ["CE", "CU", "PC", "PQ"]


class AestheticsExport(torch.nn.Module):
    """`AesMultiOutput.forward` without the padding mask: NoDAW passes a short last window unpadded."""

    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, wav):
        model = self.model
        audio = wav

        if model.wavlm_model.cfg.normalize:
            audio = torch.nn.functional.layer_norm(audio, audio.shape)

        (_, layers), _ = model.wavlm_model.extract_features(source=audio, padding_mask=None, output_layer=model.nth_layer, ret_layer_results=True)
        stacked = torch.stack([layer[0] for layer in layers], dim=-1)
        scores = []

        for name in model.axes_name:
            weights = torch.nn.functional.softmax(model.layer_weights[name], dim=-1)
            embedding = torch.einsum("tbcl,l->btc", stacked, weights).mean(dim=1)

            if model.normalize_embed:
                embedding = torch.nn.functional.normalize(embedding, dim=-1)

            scores.append(model.proj_layer[name](embedding).squeeze(-1))

        return torch.stack(scores, dim=-1)


class ClapAudioExport(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, mel):
        return torch.nn.functional.normalize(self.model.get_audio_features(input_features=mel), dim=-1)


class ClapTextExport(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, ids, att):
        return torch.nn.functional.normalize(self.model.get_text_features(input_ids=ids, attention_mask=att), dim=-1)


def export_aesthetics(out: pathlib.Path) -> None:
    from audiobox_aesthetics.model.aes import AesMultiOutput

    model = AesMultiOutput.from_pretrained("facebook/audiobox-aesthetics", revision=AESTHETICS_REVISION).float().eval()
    wrapper = AestheticsExport(model).eval()
    probe = torch.randn(1, 160000, generator=torch.Generator().manual_seed(7)) * 0.1
    target = out / "audiobox-aesthetics.onnx"

    with torch.inference_mode():
        expected = wrapper(probe).numpy()

    torch.onnx.export(wrapper, (probe,), target, input_names=["wav"], output_names=["scores"], dynamic_axes={"wav": {0: "batch", 1: "samples"}, "scores": {0: "batch"}}, opset_version=17, dynamo=False)

    actual = ort.InferenceSession(str(target), providers=["CPUExecutionProvider"]).run(None, {"wav": probe.numpy()})[0]
    check(target, expected, actual, 1e-3)

    normalize = {axis: {"mean": float(model.target_transform[axis]["mean"]), "std": float(model.target_transform[axis]["std"])} for axis in AXES}
    (out / "audiobox-aesthetics.json").write_text(json.dumps({"axes": AXES, "normalize": normalize, "sampleRate": 16000, "windowSeconds": 10}, indent=1) + "\n")


def export_clap(out: pathlib.Path, scratch: pathlib.Path) -> None:
    from transformers import ClapModel, ClapProcessor

    model = ClapModel.from_pretrained(CLAP_REPOSITORY, revision=CLAP_REVISION).eval()
    processor = ClapProcessor.from_pretrained(CLAP_REPOSITORY, revision=CLAP_REVISION)
    mel = processor.feature_extractor([probe_music()], sampling_rate=48000, return_tensors="pt")["input_features"]
    tokens = processor.tokenizer(["warm lo-fi hip hop", "aggressive heavy metal"], padding=True, return_tensors="pt")

    # References first: tracing for the export changes the model's state.
    with torch.inference_mode():
        audio = ClapAudioExport(model)(mel).numpy()
        text = ClapTextExport(model)(tokens["input_ids"], tokens["attention_mask"]).numpy()

    torch.onnx.export(ClapAudioExport(model), (mel,), scratch / "clap-audio.onnx", input_names=["mel"], output_names=["embedding"], dynamic_axes={"mel": {0: "batch"}, "embedding": {0: "batch"}}, opset_version=17, dynamo=False)
    torch.onnx.export(ClapTextExport(model), (tokens["input_ids"], tokens["attention_mask"]), scratch / "clap-text.onnx", input_names=["ids", "att"], output_names=["embedding"], dynamic_axes={"ids": {0: "batch", 1: "tokens"}, "att": {0: "batch", 1: "tokens"}, "embedding": {0: "batch"}}, opset_version=17, dynamo=False)

    for name in ["clap-audio.onnx", "clap-text.onnx"]:
        quantize_dynamic(scratch / name, out / name, weight_type=QuantType.QInt8)

    audio_onnx = ort.InferenceSession(str(out / "clap-audio.onnx"), providers=["CPUExecutionProvider"]).run(None, {"mel": mel.numpy()})[0]
    text_onnx = ort.InferenceSession(str(out / "clap-text.onnx"), providers=["CPUExecutionProvider"]).run(None, {"ids": tokens["input_ids"].numpy(), "att": tokens["attention_mask"].numpy()})[0]

    check_cosine(out / "clap-audio.onnx", audio, audio_onnx, 0.95)
    check_cosine(out / "clap-text.onnx", text, text_onnx, 0.95)

    processor.tokenizer.backend_tokenizer.save(str(out / "clap-tokenizer.json"))


def probe_music() -> np.ndarray:
    """Music-like probe: int8 CLAP keeps its cosine on real songs but not on a lone sine."""
    time = np.arange(480000) / 48000
    chord = 0.2 * np.sin(2 * np.pi * 220 * time) + 0.1 * np.sin(2 * np.pi * 277 * time) + 0.1 * np.sin(2 * np.pi * 330 * time)
    hits = 0.05 * np.random.default_rng(7).standard_normal(time.size) * (np.mod(time, 0.5) < 0.05)

    return (chord + hits).astype(np.float32)


def check(path: pathlib.Path, expected: np.ndarray, actual: np.ndarray, tolerance: float) -> None:
    difference = float(np.abs(expected - actual).max())

    if difference > tolerance:
        raise SystemExit(f"{path.name}: ONNX differs from PyTorch by {difference}")


def check_cosine(path: pathlib.Path, expected: np.ndarray, actual: np.ndarray, minimum: float) -> None:
    cosine = float(np.min(np.sum(expected * actual, axis=-1)))

    if cosine < minimum:
        raise SystemExit(f"{path.name}: int8 embedding cosine {cosine} is below {minimum}")


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: export_perception.py <out dir>")

    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as scratch:
        export_aesthetics(out)
        export_clap(out, pathlib.Path(scratch))

    print(f"[perception] exported to {out}")


if __name__ == "__main__":
    main()
