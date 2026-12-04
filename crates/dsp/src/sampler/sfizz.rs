use std::ffi::CString;
use std::os::raw::{c_int, c_void};
use std::path::Path;

use sfizz_sys as sys;

use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, ParamId, SplitEvent, SplitEventKind};

use super::pack_files::{manifest_sizes, pack_root_of, PackLibrary};
use super::sfizz_layers::LayeredSfizz;
use super::sfz_refs::{self, SfzReferences};
use super::{SamplerMode, SfizzLayer, SfizzParams, MAX_SFIZZ_LAYERS};

pub const SFIZZ: &str = "sfizz";

const SAMPLE_RATE: f32 = 48_000.0;
pub(crate) const BLOCK_FRAMES: c_int = 256;
const QUALITY: c_int = 3;
const EXPORT_PRELOAD_FRAMES: u32 = 1_024;
const LIGHT_PRELOAD_FRAMES: u32 = 4_096;
const LIGHT_VOICES: i32 = 24;
const LIGHT_QUALITY: i32 = 1;
const MODE_LIVE: c_int = 0;
const MODE_FREEWHEEL: c_int = 1;

pub fn sfizz_plan(path: impl Into<String>, gain_db: f32) -> InstrumentPlan {
    InstrumentPlan {
        kind: SFIZZ.into(),
        gain_db,
        params: serde_json::to_value(SfizzParams {
            path: path.into(),
            layers: Vec::new(),
        })
        .expect("sfizz params serialize"),
    }
}

pub fn sfizz_layered_plan(
    path: impl Into<String>,
    layers: Vec<SfizzLayer>,
    gain_db: f32,
) -> InstrumentPlan {
    InstrumentPlan {
        kind: SFIZZ.into(),
        gain_db,
        params: serde_json::to_value(SfizzParams {
            path: path.into(),
            layers,
        })
        .expect("sfizz params serialize"),
    }
}

pub fn create(
    plan: &InstrumentPlan,
    content_root: Option<&Path>,
    sample_rate: f32,
) -> Result<Box<dyn Instrument>, String> {
    create_with_mode(plan, content_root, sample_rate, SamplerMode::Live)
}

pub fn create_with_mode(
    plan: &InstrumentPlan,
    content_root: Option<&Path>,
    sample_rate: f32,
    mode: SamplerMode,
) -> Result<Box<dyn Instrument>, String> {
    if plan.kind != SFIZZ {
        return Err(format!("unknown instrument kind `{}`", plan.kind));
    }

    let params: SfizzParams = serde_json::from_value(plan.params.clone())
        .map_err(|error| format!("invalid sfizz params: {error}"))?;

    if params.layers.len() + 1 > MAX_SFIZZ_LAYERS {
        return Err(format!(
            "an sfizz instrument loads at most {MAX_SFIZZ_LAYERS} articulation layers"
        ));
    }

    super::sfz::validate_sample_path(&params.path)?;

    for layer in &params.layers {
        super::sfz::validate_sample_path(&layer.path)?;

        if !layer.gain_db.is_finite() || !(-48.0..=48.0).contains(&layer.gain_db) {
            return Err("sfizz layer gainDb must be within -48..48".into());
        }
    }

    let Some(root) = content_root else {
        return Err("sfizz sounds need a content root".into());
    };

    let first = SfizzInstrument::load_with_mode(
        &root.join(&params.path),
        root,
        sample_rate,
        mode,
        plan.gain_db,
    )?;

    if params.layers.is_empty() {
        return Ok(Box::new(first));
    }

    let mut layers = Vec::with_capacity(params.layers.len() + 1);

    layers.push(first);

    for layer in &params.layers {
        let path = root.join(&layer.path);
        let gain_db = plan.gain_db + layer.gain_db;

        layers.push(if layer.reverse == Some(true) {
            SfizzInstrument::load_reversed(&path, root, mode, gain_db)?
        } else {
            SfizzInstrument::load_with_mode(&path, root, sample_rate, mode, gain_db)?
        });
    }

    Ok(Box::new(LayeredSfizz::new(layers)))
}

fn validate_pack_references(
    pack_root: &Path,
    sfz_path: &Path,
    references: &SfzReferences,
) -> Result<(), String> {
    let sizes = manifest_sizes(pack_root)?;
    let sfz = sfz_path
        .strip_prefix(pack_root)
        .map_err(|_| "sfz path escapes its pack".to_string())?
        .to_string_lossy()
        .replace('\\', "/");

    for relative in std::iter::once(&sfz)
        .chain(references.samples.iter())
        .chain(references.includes.iter())
    {
        let expected = sizes
            .get(relative.as_str())
            .ok_or_else(|| format!("referenced file `{relative}` is not in the pack manifest"))?;
        let resolved = pack_root.join(relative);
        let metadata = std::fs::symlink_metadata(&resolved)
            .map_err(|_| format!("referenced file `{relative}` is missing"))?;

        if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
            return Err(format!(
                "referenced file `{relative}` is not a regular file"
            ));
        }

        if metadata.len() != *expected {
            return Err(format!(
                "referenced file `{relative}` has {} bytes; the pack manifest says {expected}",
                metadata.len()
            ));
        }

        if metadata.len() > sfz_refs::MAX_REFERENCED_FILE_BYTES {
            return Err(format!(
                "referenced file `{relative}` is larger than the {} MiB cap",
                sfz_refs::MAX_REFERENCED_FILE_BYTES / (1024 * 1024)
            ));
        }

        let canonical = dunce::canonicalize(&resolved)
            .map_err(|error| format!("cannot resolve `{relative}`: {error}"))?;

        if !canonical.starts_with(pack_root) {
            return Err(format!("referenced file `{relative}` escapes the pack"));
        }
    }

    Ok(())
}

pub struct SfizzInstrument {
    synth: *mut c_void,
    gain: f32,
} // Used by one thread at a time (prepared off-thread, then owned by the audio callback): the pointer moves, never shared.
unsafe impl Send for SfizzInstrument {}

impl SfizzInstrument {
    pub fn load(sfz_path: &Path, content_root: &Path, _sample_rate: f32) -> Result<Self, String> {
        Self::load_with_mode(sfz_path, content_root, _sample_rate, SamplerMode::Live, 0.0)
    }

    pub fn load_with_mode(
        sfz_path: &Path,
        content_root: &Path,
        _sample_rate: f32,
        mode: SamplerMode,
        gain_db: f32,
    ) -> Result<Self, String> {
        Self::load_checked(sfz_path, content_root, mode, gain_db, false)
    }

    pub fn load_reversed(
        sfz_path: &Path,
        content_root: &Path,
        mode: SamplerMode,
        gain_db: f32,
    ) -> Result<Self, String> {
        Self::load_checked(sfz_path, content_root, mode, gain_db, true)
    }

    fn load_checked(
        sfz_path: &Path,
        content_root: &Path,
        mode: SamplerMode,
        gain_db: f32,
        reverse: bool,
    ) -> Result<Self, String> {
        let root = dunce::canonicalize(content_root)
            .map_err(|error| format!("cannot open content root: {error}"))?;
        let sfz_path = dunce::canonicalize(sfz_path)
            .map_err(|error| format!("cannot open sfz `{}`: {error}", sfz_path.display()))?;

        if !sfz_path.starts_with(&root) {
            return Err("sfz path escapes the content root".into());
        }

        // Untrusted SFZ: every sample/include must be a regular file in its own pack, never a device, pipe or symlink out of it.
        let pack_root = pack_root_of(&root, &sfz_path)?;

        if let Some(library) = PackLibrary::of(&pack_root)? {
            return Self::load_library(&pack_root, &library, &sfz_path, mode, gain_db, reverse);
        }

        let references = sfz_refs::scan_sfz_references(&pack_root, &sfz_path)?;

        validate_pack_references(&pack_root, &sfz_path, &references)?;

        if reverse {
            let text = std::fs::read_to_string(&sfz_path)
                .map_err(|error| format!("cannot read `{}`: {error}", sfz_path.display()))?;

            return Self::open_text(&sfz_path, &reversed_regions(&text)?, mode, gain_db);
        }

        Self::open(&sfz_path, mode, gain_db)
    }

    fn load_library(
        pack_root: &Path,
        library: &PackLibrary,
        sfz_path: &Path,
        mode: SamplerMode,
        gain_db: f32,
        reverse: bool,
    ) -> Result<Self, String> {
        let sizes = manifest_sizes(pack_root)?;
        let relative = sfz_path
            .strip_prefix(pack_root)
            .map_err(|_| "sfz path escapes its pack".to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        let expected = sizes
            .get(relative.as_str())
            .ok_or_else(|| format!("`{relative}` is not in the pack manifest"))?;
        let text = std::fs::read_to_string(sfz_path)
            .map_err(|error| format!("cannot read `{relative}`: {error}"))?;

        if text.len() as u64 != *expected {
            return Err(format!(
                "`{relative}` has {} bytes; the pack manifest says {expected}",
                text.len()
            ));
        }

        for sample in sfz_refs::scan_flat_sfz(&library.root, &text)?.samples {
            library.file(&sample, sfz_refs::MAX_REFERENCED_FILE_BYTES)?;
        }

        let file_name = sfz_path
            .file_name()
            .ok_or_else(|| "sfz path has no file name".to_string())?;

        let text = if reverse {
            reversed_regions(&text)?
        } else {
            text
        };

        Self::open_text(&library.root.join(file_name), &text, mode, gain_db)
    }

    pub fn open_flat(
        root: &Path,
        text: &str,
        mode: SamplerMode,
        gain_db: f32,
    ) -> Result<Self, String> {
        let root = dunce::canonicalize(root)
            .map_err(|error| format!("cannot open the library folder: {error}"))?;

        for sample in sfz_refs::scan_flat_sfz(&root, text)?.samples {
            let file = dunce::canonicalize(root.join(&sample))
                .map_err(|_| format!("the sample `{sample}` is missing"))?;

            if !file.starts_with(&root) || !file.is_file() {
                return Err(format!(
                    "the sample `{sample}` is not a file of the library"
                ));
            }
        }

        Self::open_text(&root.join("instrument.sfz"), text, mode, gain_db)
    }

    pub fn open_local(sfz_path: &Path, mode: SamplerMode, gain_db: f32) -> Result<Self, String> {
        let sfz_path = dunce::canonicalize(sfz_path)
            .map_err(|error| format!("cannot open sfz `{}`: {error}", sfz_path.display()))?;

        Self::open(&sfz_path, mode, gain_db)
    }

    fn open(sfz_path: &Path, mode: SamplerMode, gain_db: f32) -> Result<Self, String> {
        Self::open_with(sfz_path, None, mode, gain_db)
    }

    fn open_text(
        virtual_path: &Path,
        text: &str,
        mode: SamplerMode,
        gain_db: f32,
    ) -> Result<Self, String> {
        Self::open_with(virtual_path, Some(text), mode, gain_db)
    }

    fn open_with(
        sfz_path: &Path,
        text: Option<&str>,
        mode: SamplerMode,
        gain_db: f32,
    ) -> Result<Self, String> {
        let path = CString::new(sfz_path.to_string_lossy().as_bytes())
            .map_err(|_| "sfz path contains a NUL byte".to_string())?;
        let text = text
            .map(|text| CString::new(text).map_err(|_| "sfz text contains a NUL byte".to_string()))
            .transpose()?;
        let synth = unsafe { sys::nodaw_sfizz_create(SAMPLE_RATE, BLOCK_FRAMES) };

        if synth.is_null() {
            return Err("cannot create the sfizz synth".into());
        }

        // Set before loading: a later change makes sfizz read every sample file again.
        match mode {
            SamplerMode::Export => unsafe {
                sys::nodaw_sfizz_set_preload(synth, EXPORT_PRELOAD_FRAMES);
            },
            SamplerMode::LiveLight => unsafe {
                sys::nodaw_sfizz_set_preload(synth, LIGHT_PRELOAD_FRAMES);
                sys::nodaw_sfizz_set_num_voices(synth, LIGHT_VOICES);
            },
            SamplerMode::Live => {}
        }

        let loaded = match &text {
            Some(text) => unsafe {
                sys::nodaw_sfizz_load_string(synth, path.as_ptr(), text.as_ptr())
            },
            None => unsafe { sys::nodaw_sfizz_load(synth, path.as_ptr()) },
        };

        if loaded == 0 {
            unsafe { sys::nodaw_sfizz_free(synth) };

            return Err(format!(
                "sfizz cannot load `{}` (unsupported opcode, missing sample or invalid SFZ)",
                sfz_path.display()
            ));
        }

        unsafe {
            let quality = if mode == SamplerMode::LiveLight {
                LIGHT_QUALITY
            } else {
                QUALITY
            };

            sys::nodaw_sfizz_set_quality(synth, MODE_LIVE, quality);
            sys::nodaw_sfizz_set_quality(synth, MODE_FREEWHEEL, quality);
            sys::nodaw_sfizz_set_oscillator_quality(synth, MODE_LIVE, quality);
            sys::nodaw_sfizz_set_oscillator_quality(synth, MODE_FREEWHEEL, quality);

            if mode == SamplerMode::Export {
                sys::nodaw_sfizz_set_freewheel(synth, 1);
            }
        }

        Ok(Self {
            synth,
            gain: crate::dsp::gain_from_db(gain_db),
        })
    }

    pub fn region_count(&self) -> usize {
        (unsafe { sys::nodaw_sfizz_num_regions(self.synth) } as usize)
    }

    pub fn active_voices(&self) -> usize {
        (unsafe { sys::nodaw_sfizz_active_voices(self.synth) } as usize)
    }

    pub fn preloaded_samples(&self) -> usize {
        unsafe { sys::nodaw_sfizz_preloaded_samples(self.synth) }
    }

    pub fn buffer_bytes(&self) -> usize {
        unsafe { sys::nodaw_sfizz_buffer_bytes(self.synth) }
    }

    pub fn unknown_opcodes(&self) -> Vec<String> {
        let raw = unsafe { sys::nodaw_sfizz_unknown_opcodes(self.synth) };

        if raw.is_null() {
            return Vec::new();
        }

        let text = unsafe { std::ffi::CStr::from_ptr(raw) }
            .to_string_lossy()
            .into_owned();

        unsafe { sys::nodaw_sfizz_free_string(raw) };

        let mut opcodes: Vec<String> = text
            .split(',')
            .map(str::trim)
            .filter(|opcode| !opcode.is_empty())
            .map(str::to_owned)
            .collect();

        opcodes.sort();
        opcodes.dedup();

        opcodes
    }

    pub(crate) fn note_on_aligned(
        &mut self,
        delay: c_int,
        pitch: u8,
        velocity: u8,
        align_frames: u32,
    ) {
        let align = c_int::try_from(align_frames).unwrap_or(c_int::MAX);

        unsafe {
            sys::nodaw_sfizz_note_on_aligned(
                self.synth,
                delay,
                pitch as c_int,
                velocity as c_int,
                align,
            );
        }
    }

    pub(crate) fn send(&mut self, event: SplitEventKind, delay: c_int) {
        let synth = self.synth;

        match event {
            SplitEventKind::NoteOn {
                pitch, velocity, ..
            } => unsafe {
                sys::nodaw_sfizz_note_on(synth, delay, pitch as c_int, velocity as c_int);
            },
            SplitEventKind::NoteOff { pitch, .. } => unsafe {
                sys::nodaw_sfizz_note_off(synth, delay, pitch as c_int, 0);
            },
            SplitEventKind::Control { controller, value } => unsafe {
                sys::nodaw_sfizz_cc(synth, delay, controller as c_int, value as c_int);
            },
            SplitEventKind::PitchBend { semitones } => {
                let wheel = (semitones / 2.0 * 8_192.0).clamp(-8_192.0, 8_191.0) as c_int;

                unsafe {
                    sys::nodaw_sfizz_pitch_wheel(synth, delay, wheel);
                }
            }
            SplitEventKind::Midi { .. } => {}
        }
    }
}

impl SfizzInstrument {
    pub(crate) fn render_planes(&mut self, left: &mut [f32], right: &mut [f32], frames: usize) {
        unsafe {
            sys::nodaw_sfizz_render(
                self.synth,
                left.as_mut_ptr(),
                right.as_mut_ptr(),
                frames as c_int,
            );
        }

        for sample in left[..frames].iter_mut().chain(right[..frames].iter_mut()) {
            *sample *= self.gain;
        }
    }
}

impl Drop for SfizzInstrument {
    fn drop(&mut self) {
        unsafe { sys::nodaw_sfizz_free(self.synth) };
    }
}

impl Instrument for SfizzInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        // sfizz writes contiguous channel planes, not strided interleaved pointers; fixed buffers avoid audio-thread allocation.
        let mut left = [0.0f32; BLOCK_FRAMES as usize];
        let mut right = [0.0f32; BLOCK_FRAMES as usize];
        let mut events = events.iter().peekable();
        let mut offset = 0;

        for chunk in out.chunks_mut(BLOCK_FRAMES as usize * 2) {
            let frames = chunk.len() / 2;

            if frames == 0 {
                break;
            }

            while let Some(event) = events.peek() {
                if event.frame >= offset + frames {
                    break;
                }

                self.send(event.kind, event.frame.saturating_sub(offset) as c_int);
                events.next();
            }

            self.render_planes(&mut left, &mut right, frames);

            for (index, frame) in chunk.chunks_exact_mut(2).enumerate() {
                frame[0] = left[index];
                frame[1] = right[index];
            }

            offset += frames;
        }
    }

    fn set_param_curve(&mut self, _param: ParamId, _curve: &[f32]) {}

    fn handle_event(&mut self, event: SplitEventKind) {
        self.send(event, 0);
    }

    // Also rewinds sfizz's random stream (PATCHES.md #13), so a seek back or loop pass draws the same random round robins.
    fn reset(&mut self) {
        unsafe { sys::nodaw_sfizz_all_sound_off(self.synth) };
    }

    fn is_active(&self) -> bool {
        (unsafe { sys::nodaw_sfizz_active_voices(self.synth) } > 0)
    }
}

pub(crate) fn reversed_regions(text: &str) -> Result<String, String> {
    if text.contains("#include") {
        return Err("reverse needs a flat SFZ without #include".into());
    }

    let mut out = String::with_capacity(text.len() + text.len() / 8);
    let mut rest = text;

    while let Some(at) = rest.find("<region>") {
        out.push_str(&rest[..at]);

        let body_start = at + "<region>".len();
        let body_end = rest[body_start..]
            .find('<')
            .map_or(rest.len(), |next| body_start + next);
        let body = &rest[body_start..body_end];

        if !body.contains("trigger=release") {
            out.push_str("<region> direction=reverse");
            out.push_str(body);
        }

        rest = &rest[body_end..];
    }

    out.push_str(rest);

    Ok(out)
}

#[cfg(test)]
mod reverse_tests {
    use super::reversed_regions;

    #[test]
    fn reverses_every_region_and_leaves_out_release_triggers() {
        let text = "<group> lovel=1\n<region> sample=a.wav key=60\n<region> trigger=release sample=r.wav key=60\n<region> sample=b.wav key=62\n";
        let reversed = reversed_regions(text).expect("flat");

        assert_eq!(reversed.matches("direction=reverse").count(), 2);
        assert!(!reversed.contains("r.wav"));
        assert!(reversed.starts_with("<group> lovel=1\n"));
        assert!(reversed_regions("#include \"x.sfz\"").is_err());
    }
}
