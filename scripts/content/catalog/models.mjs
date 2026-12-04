const STABILITY_TERMS = "https://huggingface.co/stabilityai/stable-audio-3-optimized/resolve/a0109036e3009e47ba7dcb8a2fec7ee6ac0d1ef8";
const SFX_GGUF = "https://huggingface.co/thepatch/stable-audio-3-small-sfx-GGUF/resolve/fcbd756cde8f9cc4d0213433d868063593d6ca22";
const SWIFT_F0 = "https://raw.githubusercontent.com/lars76/swift-f0/d1ba77fe5331310b778ebe126b6cb3656d41d24f";
const T5GEMMA_GGUF = "https://huggingface.co/thepatch/t5gemma-b-b-ul2-GGUF/resolve/26caadf5cb1b6523370caff61f6a32337f46625e";

const WHISPER_MODELS = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1";
const LYRICS_MODEL = "music-analysis/lyrics";

const HTDEMUCS_PROVENANCE = `HTDemucs v4 ("htdemucs") — provenance of the weights

Code: facebookresearch/demucs, MIT (LICENSE-demucs.txt), Copyright (c) Meta Platforms, Inc. and affiliates.
Weights: https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/955717e8-8726e21a.th
(sha256 8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4).

The weights carry no explicit license grant from Meta. The model's author, Alexandre Défossez, publishes them on
Hugging Face (https://huggingface.co/adefossez/HTDemucs) with the card metadata "license: mit"; NoDAW redistributes
them under that author-declared MIT license. Training data: MUSDB18-HQ (an academic dataset) and 800 internal songs.

Changes: the network between its spectrogram input and its spectrogram and waveform outputs was exported to ONNX
(fp32, opset 17). The STFT, iSTFT, segmenting and overlap-add run in NoDAW. The export is checked against PyTorch
(scripts/content/models/export_music_analysis.py).
`;

const MEL_ROFORMER_PROVENANCE = `Mel-Band RoFormer, vocals ("Kim" model) — provenance of the weights

Weights: https://huggingface.co/KimberleyJSN/melbandroformer (revision ac9b0614ab3cd7f77219e18ba494dfd93956c348),
MelBandRoformer.ckpt, sha256 87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e, by Kimberley Jensen.
The model card declares "license: mit"; NoDAW redistributes the weights under that author-declared MIT license.
Some redistributions of RoFormer separation weights (for example the release metadata of the unblend project) label them
CC-BY-NC-SA-4.0; the author's own card says MIT.

Architecture and code: MelBandRoformer of ZFTurbo/Music-Source-Separation-Training (MIT, LICENSE-msst.txt), after
lucidrains/BS-RoFormer (MIT, LICENSE-bs-roformer.txt). Config: configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml
at commit 84b1eac0887756b4f1a9d7a1ff49105939749ed2.

Changes: the network between the STFT and the vocal mask was exported to ONNX (opset 17); the time attention runs two mel
bands at a time and the weights are stored as fp16, cast to fp32 when loaded. The STFT, chunking and iSTFT run in NoDAW.
The export is checked against PyTorch (scripts/content/models/export_vocal_separation.py).
`;

const STABILITY_NOTICE = `This Stability AI Model is licensed under the Stability AI Community License, Copyright © Stability AI Ltd. All Rights Reserved.
Powered by Stability AI.

Changes: the weights of stabilityai/stable-audio-3-small-sfx were converted to GGUF by the sa3.cpp project
(huggingface.co/thepatch/stable-audio-3-small-sfx-GGUF): the diffusion transformer is quantized to 8 bits (Q8_0),
the SAME-S autoencoder and the conditioner stay 32-bit floats. NoDAW redistributes those files unchanged.

Gemma is provided under and subject to the Gemma Terms of Use found at ai.google.dev/gemma/terms
Changes: the T5Gemma encoder (google/t5gemma-b-b-ul2) was converted to GGUF and quantized to 8 bits (Q8_0) by the
sa3.cpp project (huggingface.co/thepatch/t5gemma-b-b-ul2-GGUF). Its use is subject to the Gemma Prohibited Use
Policy (Gemma Terms of Use, section 3.2): https://ai.google.dev/gemma/prohibited_use_policy
`;

export const MODEL_PACKS = [
  {
    id: "vocal-separation",
    name: "Clean vocal separation",
    version: "1",
    tier: "optional",
    summary: "Separates a take's vocal more cleanly when it plays in a song (Mel-Band RoFormer); without it the analysis' vocal is used.",
    license: {
      id: "MIT",
      author: "Kimberley Jensen (weights); Roman Solovyev (Music-Source-Separation-Training); Phil Wang (BS-RoFormer)",
      source: "https://huggingface.co/KimberleyJSN/melbandroformer",
    },
    files: [
      { path: "models/mel-roformer-vocals.onnx", export: "vocal-separation", license: "MIT", source: "https://huggingface.co/KimberleyJSN/melbandroformer" },
      { path: "models/mel-roformer-vocals.json", export: "vocal-separation", license: "MIT", source: "https://github.com/ZFTurbo/Music-Source-Separation-Training" },
      {
        path: "LICENSE-msst.txt",
        url: "https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/84b1eac0887756b4f1a9d7a1ff49105939749ed2/LICENSE",
        sha256: "3282dc057695ef5b9a64909a7092ca40b2c292c232580fc6ace6e5d665cc0207",
      },
      {
        path: "LICENSE-bs-roformer.txt",
        url: "https://raw.githubusercontent.com/lucidrains/BS-RoFormer/84f2b25297424e93f721d5fb9d42291c6d934284/LICENSE",
        sha256: "242a377761ef3853c662f6977e7617e3eaa347242f544968a796512135cc83e5",
      },
      { path: "PROVENANCE-mel-roformer.txt", text: MEL_ROFORMER_PROVENANCE },
    ],
    credits: [
      "Mel-Band RoFormer vocals — Kimberley Jensen, weights under the author-declared MIT license (PROVENANCE-mel-roformer.txt).",
      "  Changes: exported to ONNX between the STFT and the mask, weights stored as fp16; STFT and chunking run in NoDAW.",
      "Music-Source-Separation-Training — Roman Solovyev (ZFTurbo), MIT (LICENSE-msst.txt). BS-RoFormer — Phil Wang, MIT (LICENSE-bs-roformer.txt).",
    ],
    models: [
      {
        id: "vocal-separation/mel-roformer",
        name: "Mel-Band RoFormer (vocals)",
        kind: "vocal-separation",
        version: "kim-1",
        description: "Separates a vocal with less bleed than the analysis stems, on demand for the parts of a take used in a song.",
        runtime: "onnxruntime",
        files: { separation: "models/mel-roformer-vocals.onnx", config: "models/mel-roformer-vocals.json" },
      },
    ],
  },
  {
    id: "music-analysis",
    name: "Music analysis",
    version: "1",
    tier: "optional",
    summary: "Lets NoDAW understand audio takes you add: stems, beats and tempo, key, chords, notes, drums and the vocal's pitch (HTDemucs, Beat This!, Basic Pitch, lv-chordia, SwiftF0).",
    license: {
      id: "MIT",
      author: "Meta Platforms (HTDemucs); CPJKU (Beat This!); Spotify (Basic Pitch); Music X Lab (lv-chordia); Lars Nieradzik (SwiftF0); OpenAI and the ggml authors (Whisper, whisper.cpp)",
      source: "https://github.com/facebookresearch/demucs",
    },
    files: [
      { path: "models/htdemucs.onnx", export: "music-analysis", license: "MIT", source: "https://huggingface.co/adefossez/HTDemucs" },
      { path: "models/beat-this.onnx", export: "music-analysis", license: "MIT", source: "https://github.com/CPJKU/beat_this" },
      { path: "models/basic-pitch.onnx", export: "music-analysis", license: "Apache-2.0", source: "https://github.com/spotify/basic-pitch" },
      { path: "models/chords.onnx", export: "music-analysis", license: "MIT", source: "https://github.com/music-x-lab/ISMIR2019-Large-Vocabulary-Chord-Recognition" },
      { path: "models/chords.json", export: "music-analysis", license: "MIT", source: "https://github.com/music-x-lab/ISMIR2019-Large-Vocabulary-Chord-Recognition" },
      {
        path: "models/swift-f0.onnx",
        url: `${SWIFT_F0}/swift_f0/model.onnx`,
        sha256: "6385e8c2ebc3872e82c9ff5946228de44cd3be77a750ea53698b7dbfe94b0a22",
        license: "MIT",
        source: "https://github.com/lars76/swift-f0",
      },
      {
        path: "models/ggml-small-q5_1.bin",
        model: LYRICS_MODEL,
        url: `${WHISPER_MODELS}/ggml-small-q5_1.bin`,
        sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
        license: "MIT",
        source: "https://github.com/openai/whisper",
      },
      {
        path: "LICENSE-demucs.txt",
        url: "https://raw.githubusercontent.com/facebookresearch/demucs/e976d93ecc3865e5757426930257e200846a520a/LICENSE",
        sha256: "cf9b17822d1fcd4ff32ccbe14183386fb3adf6f2ff92dc184130823f7fc28173",
      },
      { path: "PROVENANCE-htdemucs.txt", text: HTDEMUCS_PROVENANCE },
      {
        path: "LICENSE-beat-this.txt",
        url: "https://raw.githubusercontent.com/CPJKU/beat_this/b95c8ab0c58c2d9fcfd40508ae8dffbc05ac4f5c/LICENSE",
        sha256: "909ab6549794a18e9bb243aacfadda4a5f308436fc2846f350755c53c4f06ae1",
      },
      {
        path: "LICENSE-basic-pitch.txt",
        url: "https://raw.githubusercontent.com/spotify/basic-pitch/fa5997af0a8210982619003269994a1be25eddf3/LICENSE",
        sha256: "929c910bae2152fa87199a5d0660e09263419b7eee6d4b301d05ee2aaf211c37",
      },
      {
        path: "NOTICE-basic-pitch.txt",
        url: "https://raw.githubusercontent.com/spotify/basic-pitch/fa5997af0a8210982619003269994a1be25eddf3/NOTICE",
        sha256: "b810e55c0e3b520fabb45fc2ccc74880187bf84e309971968541cc812dcde905",
      },
      {
        path: "LICENSE-lv-chordia.txt",
        url: "https://raw.githubusercontent.com/music-x-lab/ISMIR2019-Large-Vocabulary-Chord-Recognition/481f4ce703f8822b99f4037e9104ba1760e21ea3/LICENSE",
        sha256: "24fe07e4202d179f2235a1192db8e027dc3e1cd6c321ac59085a78eb2e8e0512",
      },
      { path: "LICENSE-swift-f0.txt", url: `${SWIFT_F0}/LICENSE`, sha256: "5f4711c748cf616e894fbab28144ee74f1650dfe1bbd6801c44f11e054508c18" },
      {
        path: "LICENSE-whisper.txt",
        model: LYRICS_MODEL,
        url: "https://raw.githubusercontent.com/openai/whisper/86098128c0b4f24f0e2aa2994de830614b474227/LICENSE",
        sha256: "b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d",
      },
    ],
    credits: [
      "HTDemucs v4 — Meta Platforms, Inc. and affiliates; code MIT (LICENSE-demucs.txt), weights under the author-declared MIT license (PROVENANCE-htdemucs.txt).",
      "  Changes: exported to ONNX between the spectrogram and the outputs; STFT and overlap-add run in NoDAW.",
      "Beat This! final0 — Institute of Computational Perception, JKU Linz, MIT for code and weights (LICENSE-beat-this.txt). Changes: exported to ONNX without the mel front end.",
      "Basic Pitch — Spotify AB, Apache-2.0 (LICENSE-basic-pitch.txt, NOTICE-basic-pitch.txt). nmp.onnx unchanged; note creation ported to Rust.",
      "lv-chordia (ISMIR 2019 large-vocabulary chord recognition) — Music X Lab, MIT (LICENSE-lv-chordia.txt). Changes: the five networks exported to ONNX as one averaged ensemble; CQT and Viterbi decoding ported to Rust.",
      "SwiftF0 0.3.0 — Lars Nieradzik, MIT (LICENSE-swift-f0.txt). model.onnx unchanged; the windowing ported to Rust.",
      { model: LYRICS_MODEL, text: "Whisper small — OpenAI, MIT (LICENSE-whisper.txt); ggml conversion and q5_1 quantisation by the whisper.cpp project." },
    ],
    models: [
      {
        id: "music-analysis/core",
        name: "HTDemucs + Beat This! + Basic Pitch + lv-chordia + SwiftF0",
        kind: "music-analysis",
        version: "2",
        description: "Splits a song into drums, bass, other and vocals and finds its beats, notes, chords and the vocal's pitch, on the CPU.",
        runtime: "onnxruntime",
        files: {
          separation: "models/htdemucs.onnx",
          beats: "models/beat-this.onnx",
          notes: "models/basic-pitch.onnx",
          chords: "models/chords.onnx",
          chordTable: "models/chords.json",
          pitch: "models/swift-f0.onnx",
        },
      },
      {
        id: LYRICS_MODEL,
        name: "Whisper small (multilingual, q5_1)",
        kind: "lyrics",
        version: "small-q5_1",
        description: "Transcribes sung lyrics with their timing from the vocal stem, on the CPU.",
        runtime: "whisper",
        files: { model: "models/ggml-small-q5_1.bin" },
      },
    ],
  },
  {
    id: "perception-models",
    name: "Perception models",
    version: "1",
    tier: "optional",
    summary: "Lets the assistant rate production quality and compare renders with descriptions (Audiobox Aesthetics, LAION-CLAP).",
    license: { id: "CC-BY-4.0", author: "Meta Platforms (Audiobox Aesthetics); LAION (CLAP)", source: "https://github.com/facebookresearch/audiobox-aesthetics" },
    files: [
      { path: "models/audiobox-aesthetics.onnx", export: "perception", license: "CC-BY-4.0", source: "https://huggingface.co/facebook/audiobox-aesthetics" },
      { path: "models/audiobox-aesthetics.json", export: "perception", license: "CC-BY-4.0", source: "https://huggingface.co/facebook/audiobox-aesthetics" },
      { path: "models/clap-audio.onnx", export: "perception", license: "Apache-2.0", source: "https://huggingface.co/laion/larger_clap_music_and_speech" },
      { path: "models/clap-text.onnx", export: "perception", license: "Apache-2.0", source: "https://huggingface.co/laion/larger_clap_music_and_speech" },
      { path: "models/clap-tokenizer.json", export: "perception", license: "Apache-2.0", source: "https://huggingface.co/laion/larger_clap_music_and_speech" },
      {
        path: "LICENSE-audiobox-aesthetics.txt",
        url: "https://raw.githubusercontent.com/facebookresearch/audiobox-aesthetics/2618e9d451b456e9328b39495b5e6234678aa550/LICENSE",
        sha256: "9e5f1b3c610b9c2da5c313bf81d577a7d1acec686bdb0384edefa6df0f90cd94",
      },
      {
        path: "LICENSE-apache-2.0.txt",
        url: "https://raw.githubusercontent.com/huggingface/transformers/e598fbad926d80bc356c0c4d96532030e3dfdb62/LICENSE",
        sha256: "77fd4710def9ec3c0f6225800e0235f15a425abd4a8b03559127fcd782612049",
      },
    ],
    credits: [
      "Audiobox Aesthetics — Meta Platforms, Inc. and affiliates, CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/).",
      "  Weights: https://huggingface.co/facebook/audiobox-aesthetics (revision 9b1dd8e). Changes: exported to ONNX without the padding mask.",
      "LAION-CLAP larger_clap_music_and_speech — LAION, Apache-2.0.",
      "  Weights: https://huggingface.co/laion/larger_clap_music_and_speech (revision 195c3a3). Changes: audio and text towers exported to ONNX and quantized to int8.",
    ],
    models: [
      {
        id: "perception-models/scores",
        name: "Audiobox Aesthetics + LAION-CLAP",
        kind: "perception",
        version: "1",
        description: "Production quality, complexity, enjoyment and usefulness scores and audio-to-text similarity for listen.",
        runtime: "onnxruntime",
        files: {
          aesthetics: "models/audiobox-aesthetics.onnx",
          aestheticsConfig: "models/audiobox-aesthetics.json",
          clapAudio: "models/clap-audio.onnx",
          clapText: "models/clap-text.onnx",
          clapTokenizer: "models/clap-tokenizer.json",
        },
      },
    ],
  },
  {
    id: "stable-audio-sfx",
    name: "Stable Audio 3 Small SFX",
    version: "1.0",
    tier: "optional",
    summary: "Generates sound effects from text descriptions on this computer (Stability AI). Powered by Stability AI.",
    license: { id: "LicenseRef-StabilityAI-Community", author: "Stability AI Ltd.", source: "https://huggingface.co/stabilityai/stable-audio-3-small-sfx" },
    acceptance: {
      summary: [
        "Stable Audio 3 Small SFX is licensed under the Stability AI Community License. Use, including commercial use, is free for individuals and organizations with less than USD 1,000,000 in annual revenue; above that a Stability AI enterprise license is required.",
        "Sounds you generate belong to you, and you are responsible for them and their use. They must not be used to train other foundational generative models.",
        "You agree to Stability AI's Acceptable Use Policy and, for the included T5Gemma text encoder, to the Gemma Terms of Use including the Gemma Prohibited Use Policy (section 3.2).",
        'NoDAW shows "Powered by Stability AI" wherever generated sounds are credited.',
      ].join(" "),
      documents: [
        { title: "Stability AI Community License", url: "https://stability.ai/community-license-agreement" },
        { title: "Stability AI Acceptable Use Policy", url: "https://stability.ai/use-policy" },
        { title: "Gemma Terms of Use", url: "https://ai.google.dev/gemma/terms" },
        { title: "Gemma Prohibited Use Policy", url: "https://ai.google.dev/gemma/prohibited_use_policy" },
      ],
    },
    files: [
      {
        path: "models/stable-audio-3-small-sfx-dit-0.5B-v1.0-Q8_0.gguf",
        url: `${SFX_GGUF}/stable-audio-3-small-sfx-dit-0.5B-v1.0-Q8_0.gguf`,
        sha256: "cceae541b7241d0fd67b1d0bae036e03d0cd8cbdd7a485db7d5505ddc118943a",
        license: "LicenseRef-StabilityAI-Community",
        source: "https://huggingface.co/stabilityai/stable-audio-3-small-sfx",
      },
      {
        path: "models/stable-audio-3-small-sfx-same-s-v1.0-F32.gguf",
        url: `${SFX_GGUF}/stable-audio-3-small-sfx-same-s-v1.0-F32.gguf`,
        sha256: "6868bc2b7c4e893490d505511b1a2473d13add58f7f186828b4c620d804920b7",
        license: "LicenseRef-StabilityAI-Community",
        source: "https://huggingface.co/stabilityai/stable-audio-3-small-sfx",
      },
      {
        path: "models/stable-audio-3-small-sfx-conditioner-v1.0-F32.gguf",
        url: `${SFX_GGUF}/stable-audio-3-small-sfx-conditioner-v1.0-F32.gguf`,
        sha256: "c4f253c47d8feadb236619b2fe72a5df9c6a99751382738ed4b96be7ad1bc517",
        license: "LicenseRef-StabilityAI-Community",
        source: "https://huggingface.co/stabilityai/stable-audio-3-small-sfx",
      },
      {
        path: "models/t5gemma-b-b-ul2-encoder-0.3B-v1.0-Q8_0.gguf",
        url: `${T5GEMMA_GGUF}/t5gemma-b-b-ul2-encoder-0.3B-v1.0-Q8_0.gguf`,
        sha256: "3a182ed5d3c9d551069dd715f4f7714768a9da1783a48e0558e7bcb3b9acb1b6",
        license: "LicenseRef-Gemma",
        source: "https://huggingface.co/google/t5gemma-b-b-ul2",
      },
      {
        path: "models/t5gemma-b-b-ul2-v1.0-vocab.gguf",
        url: `${T5GEMMA_GGUF}/t5gemma-b-b-ul2-v1.0-vocab.gguf`,
        sha256: "d58ef75568789d5d394a67231c853803bd24778d136aa0d1990210bcdd485d32",
        license: "LicenseRef-Gemma",
        source: "https://huggingface.co/google/t5gemma-b-b-ul2",
      },
      { path: "LICENSE.md", url: `${STABILITY_TERMS}/LICENSE.md`, sha256: "d6f6b1a4dce5c852bd6d7d9482d002baf0ccdb71e662250b73be9eec8764ee8d" },
      { path: "LICENSE_GEMMA.md", url: `${STABILITY_TERMS}/LICENSE_GEMMA.md`, sha256: "e77acc0d3163bb7534675045c584b4d04b387b529239fc4b3647da0a01ba4745" },
      { path: "NOTICE.txt", text: STABILITY_NOTICE },
    ],
    credits: [
      "Stable Audio 3 Small SFX — Stability AI Ltd., Stability AI Community License (LICENSE.md, NOTICE.txt). Powered by Stability AI.",
      "T5Gemma b-b-ul2 encoder — Google, Gemma Terms of Use (LICENSE_GEMMA.md).",
      "GGUF conversion — the sa3.cpp project (betweentwomidnights and contributors).",
    ],
    models: [
      {
        id: "stable-audio-sfx/small-sfx",
        name: "Stable Audio 3 Small SFX",
        kind: "sfx-generator",
        version: "1.0",
        description: "Text-to-sound-effect model: foley, creatures, weather, machines and ambiences up to 30 s, generated on the CPU.",
        runtime: "sa3",
        files: {
          dit: "models/stable-audio-3-small-sfx-dit-0.5B-v1.0-Q8_0.gguf",
          autoencoder: "models/stable-audio-3-small-sfx-same-s-v1.0-F32.gguf",
          conditioner: "models/stable-audio-3-small-sfx-conditioner-v1.0-F32.gguf",
          textEncoder: "models/t5gemma-b-b-ul2-encoder-0.3B-v1.0-Q8_0.gguf",
          vocab: "models/t5gemma-b-b-ul2-v1.0-vocab.gguf",
        },
        options: { variant: "small-sfx", ditEncoding: "q8_0", textEncoderEncoding: "q8_0", autoencoderEncoding: "f32" },
        attribution: "Powered by Stability AI",
      },
    ],
  },
];
