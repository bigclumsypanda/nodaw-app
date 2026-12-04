use std::collections::HashMap;
use std::io::Cursor;

use base64::prelude::{Engine as _, BASE64_STANDARD};
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, ImageReader, Limits, RgbImage};
use serde::{Deserialize, Serialize};

use crate::filesystem::read_binary_file;
use crate::format::MAX_WORKSPACE_FILE_BYTES as MAX_COVER_BYTES;
use crate::persistence::workspace_files::{
    workspace_file_store, StoredWorkspaceFile, WorkspaceBlobs,
};
use crate::security::error::CommandError;

const EMBED_EDGE: u32 = 1_400;
const EMBED_AS_IS_BYTES: usize = 2 * 1024 * 1024;
const EMBED_QUALITY: u8 = 90;
const THUMBNAIL_QUALITY: u8 = 85;
const MAX_DECODE_EDGE: u32 = 12_000;
const MAX_DECODE_BYTES: u64 = 640 * 1024 * 1024;
const MIN_THUMBNAIL_EDGE: u32 = 32;
const MAX_THUMBNAIL_EDGE: u32 = 1_024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoverImage {
    pub data: Vec<u8>,
}

#[derive(Default)]
pub struct CoverCache {
    prepared: HashMap<String, CoverImage>,
}

impl CoverCache {
    pub fn get(&mut self, sha256: &str) -> Result<&CoverImage, String> {
        if !self.prepared.contains_key(sha256) {
            let bytes = workspace_file_store()
                .read(sha256)
                .map_err(|error| format!("the cover is not on this computer: {error}"))?;

            self.prepared.insert(sha256.to_owned(), embeddable(&bytes)?);
        }

        Ok(&self.prepared[sha256])
    }
}

pub fn embeddable(bytes: &[u8]) -> Result<CoverImage, String> {
    let format = image::guess_format(bytes)
        .map_err(|_| "the cover is not a PNG, JPEG or WebP picture".to_string())?;
    let (width, height) = dimensions(bytes, format)?;

    if format == ImageFormat::Jpeg
        && width.max(height) <= EMBED_EDGE
        && bytes.len() <= EMBED_AS_IS_BYTES
    {
        return Ok(CoverImage {
            data: bytes.to_vec(),
        });
    }

    let picture = decode(bytes, format)?;

    Ok(CoverImage {
        data: jpeg(&fitted(&picture, EMBED_EDGE), EMBED_QUALITY)?,
    })
}

fn dimensions(bytes: &[u8], format: ImageFormat) -> Result<(u32, u32), String> {
    let (width, height) = reader(bytes, format)
        .into_dimensions()
        .map_err(|error| format!("the cover cannot be read: {error}"))?;

    if width == 0 || height == 0 || width > MAX_DECODE_EDGE || height > MAX_DECODE_EDGE {
        return Err(format!(
            "covers are up to {MAX_DECODE_EDGE} pixels on each side"
        ));
    }

    Ok((width, height))
}

fn decode(bytes: &[u8], format: ImageFormat) -> Result<DynamicImage, String> {
    dimensions(bytes, format)?;

    reader(bytes, format)
        .decode()
        .map_err(|error| format!("the cover cannot be read: {error}"))
}

fn reader(bytes: &[u8], format: ImageFormat) -> ImageReader<Cursor<&[u8]>> {
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();

    limits.max_image_width = Some(MAX_DECODE_EDGE);
    limits.max_image_height = Some(MAX_DECODE_EDGE);
    limits.max_alloc = Some(MAX_DECODE_BYTES);
    reader.limits(limits);

    reader
}

fn fitted(picture: &DynamicImage, edge: u32) -> RgbImage {
    let scaled = if picture.width().max(picture.height()) > edge {
        picture.resize(edge, edge, FilterType::Lanczos3)
    } else {
        picture.clone()
    };
    let rgba = scaled.to_rgba8();
    let mut rgb = RgbImage::new(rgba.width(), rgba.height());

    for (target, source) in rgb.pixels_mut().zip(rgba.pixels()) {
        let alpha = u16::from(source[3]);

        for channel in 0..3 {
            target[channel] =
                ((u16::from(source[channel]) * alpha + 255 * (255 - alpha)) / 255) as u8;
        }
    }

    rgb
}

fn jpeg(picture: &RgbImage, quality: u8) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();

    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality)
        .encode_image(picture)
        .map_err(|error| format!("the cover cannot be written: {error}"))?;

    Ok(out)
}

#[tauri::command(rename = "covers.pick")]
pub async fn covers_pick() -> Result<Option<StoredWorkspaceFile>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose a cover picture")
        .add_filter("Pictures", &["png", "jpg", "jpeg", "webp"])
        .pick_file()
        .await;
    let Some(file) = picked else {
        return Ok(None);
    };

    tauri::async_runtime::spawn_blocking(move || {
        let path = file.path();
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("cover")
            .to_owned();
        let (bytes, _) = read_binary_file(path, Some(MAX_COVER_BYTES as u64))
            .map_err(|error| CommandError::service(format!("{name}: {error}")))?;
        let format = image::guess_format(&bytes).ok();

        if !matches!(
            format,
            Some(ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP)
        ) {
            return Err(CommandError::service(format!(
                "{name}: a cover is a PNG, JPEG or WebP picture"
            )));
        }

        workspace_file_store()
            .import(&name, &bytes)
            .map(Some)
            .map_err(CommandError::service)
    })
    .await
    .map_err(|error| CommandError::service(format!("cover pick failed: {error}")))?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CoverThumbnailRequest {
    sha256: String,
    edge: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverThumbnail {
    data_base64: String,
    width: u32,
    height: u32,
}

#[tauri::command(rename = "covers.thumbnail", async)]
pub fn covers_thumbnail(request: CoverThumbnailRequest) -> Result<CoverThumbnail, CommandError> {
    if !crate::format::workspace_files::is_sha256(&request.sha256) {
        return Err(CommandError::service("the cover is not a stored picture"));
    }

    let edge = request.edge.clamp(MIN_THUMBNAIL_EDGE, MAX_THUMBNAIL_EDGE);
    let bytes = workspace_file_store()
        .read(&request.sha256)
        .map_err(CommandError::service)?;
    let format = image::guess_format(&bytes)
        .map_err(|_| CommandError::service("the cover is not a PNG, JPEG or WebP picture"))?;
    let picture = decode(&bytes, format).map_err(CommandError::service)?;
    let data = jpeg(&fitted(&picture, edge), THUMBNAIL_QUALITY).map_err(CommandError::service)?;

    Ok(CoverThumbnail {
        data_base64: BASE64_STANDARD.encode(data),
        width: picture.width(),
        height: picture.height(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32, height: u32, alpha: u8) -> Vec<u8> {
        let picture =
            image::RgbaImage::from_pixel(width, height, image::Rgba([200, 40, 40, alpha]));
        let mut out = Vec::new();

        DynamicImage::ImageRgba8(picture)
            .write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .unwrap();
        out
    }

    #[test]
    fn a_large_or_transparent_cover_is_embedded_as_a_fitted_jpeg_on_white() {
        let cover = embeddable(&png(3_000, 2_000, 0)).unwrap();
        let decoded = image::load_from_memory(&cover.data).unwrap();

        assert_eq!(image::guess_format(&cover.data).unwrap(), ImageFormat::Jpeg);
        assert_eq!((decoded.width(), decoded.height()), (1_400, 933));
        assert!(decoded
            .to_rgb8()
            .pixels()
            .all(|pixel| pixel[0] > 240 && pixel[1] > 240));
    }

    #[test]
    fn a_small_jpeg_is_embedded_unchanged_and_nothing_else_is_taken() {
        let small = jpeg(
            &RgbImage::from_pixel(600, 600, image::Rgb([10, 20, 30])),
            80,
        )
        .unwrap();

        assert_eq!(embeddable(&small).unwrap().data, small);
        assert!(embeddable(b"%PDF-1.7 not a picture").is_err());
    }
}
