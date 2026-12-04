use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RenderErrorCode {
    InvalidInput,
    UnsafeDimensions,
    RasterAllocationFailed,
    PngEncodingFailed,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderError {
    pub code: RenderErrorCode,
    pub message: String,
}
impl std::fmt::Display for RenderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for RenderError {}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InternalImageRequest {
    pub svg: String,
    pub width: u32,
    pub height: u32,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InternalImageResult {
    pub png_base64: String,
    pub width: u32,
    pub height: u32,
}
pub const MAX_EMBEDDED_IMAGE_BYTES: usize = 2 * 1024 * 1024;

const MAX_SVG_BYTES: usize = 4 * 1024 * 1024;

const STRIP_FONT: &[u8] = include_bytes!("../../assets/fonts/NotoSans-Regular.ttf");

fn strip_fontdb() -> std::sync::Arc<usvg::fontdb::Database> {
    let mut database = usvg::fontdb::Database::new();

    database.load_font_data(STRIP_FONT.to_vec());
    database.set_sans_serif_family("Noto Sans");
    database.set_monospace_family("Noto Sans");

    std::sync::Arc::new(database)
}

// PNG only, bounded, no external or string hrefs: the renderer never touches the filesystem or network.
fn resolve_embedded_png(
    mime: &str,
    data: std::sync::Arc<Vec<u8>>,
    _options: &usvg::Options,
) -> Option<usvg::ImageKind> {
    if mime != "image/png" || data.len() > MAX_EMBEDDED_IMAGE_BYTES {
        return None;
    }

    if !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return None;
    }

    Some(usvg::ImageKind::PNG(data))
}

pub fn render_internal_image(
    request: &InternalImageRequest,
) -> Result<InternalImageResult, RenderError> {
    let fail = |code, message: &str| RenderError {
        code,
        message: message.into(),
    };
    if request.svg.len() > MAX_SVG_BYTES {
        return Err(fail(
            RenderErrorCode::InvalidInput,
            "internal image exceeds input limit",
        ));
    }
    if request.width == 0
        || request.height == 0
        || request.width > 4096
        || request.height > 4096
        || u64::from(request.width) * u64::from(request.height) > 16 * 1024 * 1024
    {
        return Err(fail(
            RenderErrorCode::UnsafeDimensions,
            "internal image dimensions exceed limits",
        ));
    }
    let options = usvg::Options {
        fontdb: strip_fontdb(),
        image_href_resolver: usvg::ImageHrefResolver {
            resolve_data: Box::new(resolve_embedded_png),
            resolve_string: Box::new(|_, _| None),
        },
        ..usvg::Options::default()
    };
    let tree = usvg::Tree::from_str(&request.svg, &options)
        .map_err(|_| fail(RenderErrorCode::InvalidInput, "invalid internal SVG"))?;
    let mut pixmap =
        resvg::tiny_skia::Pixmap::new(request.width, request.height).ok_or_else(|| {
            fail(
                RenderErrorCode::RasterAllocationFailed,
                "cannot allocate image",
            )
        })?;
    let transform = resvg::tiny_skia::Transform::from_scale(
        request.width as f32 / tree.size().width(),
        request.height as f32 / tree.size().height(),
    );
    resvg::render(&tree, transform, &mut pixmap.as_mut());
    let png = pixmap
        .encode_png()
        .map_err(|_| fail(RenderErrorCode::PngEncodingFailed, "cannot encode image"))?;
    Ok(InternalImageResult {
        png_base64: STANDARD.encode(png),
        width: request.width,
        height: request.height,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn embeds_a_bounded_data_uri_png_and_rejects_other_payloads() {
        let png = STANDARD.decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
        ).unwrap();
        let svg = format!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 32 24"><image x="0" y="0" width="32" height="24" xlink:href="data:image/png;base64,{}"/></svg>"##,
            STANDARD.encode(&png)
        );
        let request = InternalImageRequest {
            svg,
            width: 64,
            height: 48,
        };
        let result = render_internal_image(&request).unwrap();

        assert!(STANDARD
            .decode(result.png_base64)
            .unwrap()
            .starts_with(b"\x89PNG"));

        let bad = InternalImageRequest {
            svg: r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 24"><image width="32" height="24" href="data:image/gif;base64,R0lGODlhAQABAAAAACw="/></svg>"##.into(),
            width: 64,
            height: 48,
        };

        assert!(
            render_internal_image(&bad).is_ok(),
            "unsupported hrefs must be skipped, not fatal"
        );
    }

    #[test]
    fn draws_embedded_png_pixels_over_the_background() {
        let png = STANDARD.decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
        ).unwrap();
        let svg = format!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 32 24"><rect width="32" height="24" fill="#000000"/><image x="4" y="4" width="24" height="16" xlink:href="data:image/png;base64,{}"/></svg>"##,
            STANDARD.encode(&png)
        );
        let result = render_internal_image(&InternalImageRequest {
            svg,
            width: 64,
            height: 48,
        })
        .unwrap();
        let pixmap =
            resvg::tiny_skia::Pixmap::decode_png(&STANDARD.decode(result.png_base64).unwrap())
                .unwrap();
        let pixel = pixmap.pixel(32, 24).expect("pixel");
        let background = pixmap.pixel(2, 2).expect("pixel");

        assert!(
            pixel.red() > 100 && pixel.green() < 100 && pixel.blue() < 100,
            "embedded image was not drawn: {:?}",
            (pixel.red(), pixel.green(), pixel.blue())
        );
        assert!(background.red() < 20, "background changed");
    }

    #[test]
    fn draws_bundled_font_text_pixels() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 16"><rect width="64" height="16" fill="#000000"/><text x="2" y="12" font-family="Noto Sans" font-size="12" fill="#ffffff">A#2 120</text></svg>"##;
        let result = render_internal_image(&InternalImageRequest {
            svg: svg.into(),
            width: 128,
            height: 32,
        })
        .unwrap();
        let pixmap =
            resvg::tiny_skia::Pixmap::decode_png(&STANDARD.decode(result.png_base64).unwrap())
                .unwrap();
        let bright = (0..pixmap.width())
            .flat_map(|x| (0..pixmap.height()).map(move |y| (x, y)))
            .filter(|(x, y)| {
                pixmap
                    .pixel(*x, *y)
                    .map(|pixel| pixel.red() > 120)
                    .unwrap_or(false)
            })
            .count();

        assert!(bright > 20, "text was not drawn ({bright} bright pixels)");
    }

    #[test]
    fn draws_every_strip_panel_pixels() {
        let png = STANDARD.decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
        ).unwrap();
        let svg = format!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 120">
<rect width="200" height="120" fill="#11131a"/>
<rect x="8" y="20" width="184" height="60" fill="#171a23" stroke="#272b38"/>
<rect x="20" y="40" width="40" height="4" fill="#4f8cff"/>
<rect x="8" y="84" width="184" height="12" fill="#151821"/>
<polyline points="8,90 40,86 80,94 120,88 160,92 192,90" fill="none" stroke="#5ad39a" stroke-width="1"/>
<rect x="8" y="98" width="184" height="18" fill="#0d0f15"/>
<image x="9" y="99" width="182" height="16" preserveAspectRatio="none" xlink:href="data:image/png;base64,{}"/>
<text x="8" y="14" font-family="Noto Sans" font-size="10" fill="#c8cbd6">A#2 120</text>
</svg>"##,
            STANDARD.encode(&png)
        );
        let result = render_internal_image(&InternalImageRequest {
            svg,
            width: 400,
            height: 240,
        })
        .unwrap();
        let pixmap =
            resvg::tiny_skia::Pixmap::decode_png(&STANDARD.decode(result.png_base64).unwrap())
                .unwrap();
        let panel_bright = |x: u32, y: u32| {
            let mut best = 0u32;

            for offset_x in 0..5 {
                for offset_y in 0..5 {
                    let probe_x = x.saturating_add(offset_x).min(pixmap.width() - 1);
                    let probe_y = y.saturating_add(offset_y).min(pixmap.height() - 1);
                    let pixel = pixmap.pixel(probe_x, probe_y).expect("pixel");

                    best =
                        best.max(pixel.red() as u32 + pixel.green() as u32 + pixel.blue() as u32);
                }
            }

            best
        };

        assert!(panel_bright(58, 80) > 150, "piano roll note missing");
        assert!(panel_bright(78, 170) > 150, "waveform missing");
        assert!(panel_bright(198, 208) > 150, "spectrogram missing");
        assert!(panel_bright(16, 16) > 200, "label text missing");
    }

    #[test]
    fn renders_a_bounded_internal_diagram_to_png_and_rejects_unsafe_dimensions() {
        let mut request = InternalImageRequest {
            svg: r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 24"><rect width="32" height="24" fill="#2255aa"/></svg>"##.into(),
            width: 64, height: 48,
        };
        let result = render_internal_image(&request).unwrap();
        let bytes = STANDARD.decode(result.png_base64).unwrap();
        assert!(bytes.starts_with(b"\x89PNG\r\n\x1a\n"));
        assert_eq!(result.width, 64);
        request.width = 0;
        assert!(matches!(
            render_internal_image(&request).unwrap_err().code,
            RenderErrorCode::UnsafeDimensions
        ));
        request.width = 4097;
        assert!(render_internal_image(&request).is_err());
    }
}
