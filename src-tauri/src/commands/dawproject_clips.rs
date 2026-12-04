use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodaw_dsp::clip::{ClipParams, CLIP};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::sampler::wav::SampleData;

use crate::commands::handoff::{escape_xml, frame_to_beats, frame_to_seconds, IdGen};

pub struct RegionFile {
    pub track: String,
    pub file: PathBuf,
    pub at_frame: u64,
    pub length_frames: u64,
    pub fade_in_frames: u32,
    pub fade_out_frames: u32,
}

pub fn write_regions(
    plan: &RenderPlan,
    load: &dyn Fn(&str) -> Result<Arc<SampleData>, String>,
    dir: &Path,
) -> Result<Vec<RegionFile>, String> {
    let mut files = Vec::new();

    for track in plan
        .tracks
        .iter()
        .filter(|track| track.instrument.kind == CLIP)
    {
        let params = ClipParams::parse(&track.instrument.params)?;

        for (index, region) in params.regions.iter().enumerate() {
            let data = load(&region.path)?;
            let channels = usize::from(data.channels.max(1));
            let available = (data.frames as u64).saturating_sub(region.offset_frames);
            let length = region.length_frames.min(available);
            let gain = nodaw_dsp::dsp::gain_from_db(region.gain_db);
            let file = dir.join(format!("clip-{}-{}.wav", safe(&track.id), index + 1));
            let spec = hound::WavSpec {
                channels: 2,
                sample_rate: 48_000,
                bits_per_sample: 32,
                sample_format: hound::SampleFormat::Float,
            };
            let mut writer =
                hound::WavWriter::create(&file, spec).map_err(|error| error.to_string())?;

            for frame in 0..length as usize {
                let base = (region.offset_frames as usize + frame) * channels;

                writer
                    .write_sample(data.data[base] * gain)
                    .map_err(|error| error.to_string())?;
                writer
                    .write_sample(data.data[base + channels.min(2) - 1] * gain)
                    .map_err(|error| error.to_string())?;
            }

            writer.finalize().map_err(|error| error.to_string())?;
            files.push(RegionFile {
                track: track.id.clone(),
                file,
                at_frame: region.at_frame,
                length_frames: length,
                fade_in_frames: region.fade_in_frames,
                fade_out_frames: region.fade_out_frames,
            });
        }
    }

    Ok(files)
}

pub fn lane_xml(
    out: &mut String,
    plan: &RenderPlan,
    track: &str,
    lane_track: &str,
    ids: &mut IdGen,
    regions: &[RegionFile],
) {
    let regions: Vec<&RegionFile> = regions
        .iter()
        .filter(|region| region.track == track)
        .collect();

    if regions.is_empty() {
        return;
    }

    out.push_str(&format!(
        "      <Lanes track=\"{lane_track}\" id=\"{}\">\n",
        ids.next()
    ));
    out.push_str(&format!("        <Clips id=\"{}\">\n", ids.next()));

    for (index, region) in regions.iter().enumerate() {
        let start = frame_to_beats(plan, region.at_frame);
        let end = frame_to_beats(plan, region.at_frame + region.length_frames);
        let seconds = frame_to_seconds(region.length_frames);
        let name = region
            .file
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();

        out.push_str(&format!(
            "          <Clip time=\"{start:.6}\" duration=\"{:.6}\" contentTimeUnit=\"seconds\" playStart=\"0.0\" fadeTimeUnit=\"seconds\" fadeInTime=\"{:.6}\" fadeOutTime=\"{:.6}\" enable=\"false\" name=\"{}\">\n",
            (end - start).max(0.0),
            frame_to_seconds(u64::from(region.fade_in_frames)),
            frame_to_seconds(u64::from(region.fade_out_frames)),
            escape_xml(&format!("{track} clip {}", index + 1)),
        ));
        out.push_str(&format!(
            "            <Audio algorithm=\"raw\" channels=\"2\" duration=\"{seconds:.6}\" sampleRate=\"48000\" id=\"{}\">\n",
            ids.next()
        ));
        out.push_str(&format!(
            "              <File path=\"audio/{}\"/>\n",
            escape_xml(&name)
        ));
        out.push_str("            </Audio>\n");
        out.push_str("          </Clip>\n");
    }

    out.push_str("        </Clips>\n");
    out.push_str("      </Lanes>\n");
}

fn safe(id: &str) -> String {
    id.chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' || character == '_' {
                character
            } else {
                '-'
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_region_becomes_its_own_disabled_clip_with_its_file() {
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.tracks.truncate(1);
        plan.tracks[0].id = "vox".into();
        plan.tracks[0].instrument = nodaw_dsp::plan::InstrumentPlan {
            kind: CLIP.into(),
            gain_db: 0.0,
            params: serde_json::json!({ "regions": [
                { "path": "@takes/a.wav", "atFrame": 0, "lengthFrames": 4_800, "offsetFrames": 0, "gainDb": -6.0, "fadeInFrames": 480, "fadeOutFrames": 480 },
                { "path": "@takes/a.wav", "atFrame": 96_000, "lengthFrames": 9_600, "offsetFrames": 0, "gainDb": 0.0, "fadeInFrames": 0, "fadeOutFrames": 0 }
            ] }),
        };

        let folder = tempfile::tempdir().unwrap();
        let dir = folder.path();

        let audio = Arc::new(SampleData {
            channels: 2,
            frames: 48_000,
            data: vec![0.5; 96_000],
        });
        let regions = write_regions(&plan, &|_| Ok(audio.clone()), dir).unwrap();
        let mut xml = String::new();

        lane_xml(&mut xml, &plan, "vox", "t1", &mut IdGen::new(), &regions);

        assert_eq!(regions.len(), 2);
        assert_eq!(xml.matches("<Clip time=").count(), 2, "{xml}");
        assert!(xml.contains("audio/clip-vox-1.wav") && xml.contains("audio/clip-vox-2.wav"));
        assert!(xml.contains("enable=\"false\""));
        assert!(xml.contains(&format!("time=\"{:.6}\"", frame_to_beats(&plan, 96_000))));

        let first: Vec<f32> = hound::WavReader::open(&regions[0].file)
            .unwrap()
            .into_samples()
            .map(Result::unwrap)
            .collect();

        assert_eq!(first.len(), 9_600);
        assert!(
            (first[0] - 0.5 * nodaw_dsp::dsp::gain_from_db(-6.0)).abs() < 1e-6,
            "the region's gain is in its file"
        );
    }
}
