use nodaw_dsp::testing::fixture_checksum;

fn main() {
    let mut arguments = std::env::args().skip(1);
    let frames: usize = arguments
        .next()
        .and_then(|value| value.parse().ok())
        .unwrap_or(480_000);
    let mut blocks: Vec<usize> = arguments.filter_map(|value| value.parse().ok()).collect();

    if blocks.is_empty() {
        blocks = vec![1, 64, 512, 1024, 4096];
    }

    println!("{{");
    println!("  \"frames\": {frames},");
    println!("  \"planVersion\": {},", nodaw_dsp::PLAN_VERSION);
    println!("  \"checksums\": {{");

    for (index, block) in blocks.iter().enumerate() {
        let checksum = fixture_checksum(*block, frames);
        let comma = if index + 1 == blocks.len() { "" } else { "," };
        println!("    \"{block}\": \"{checksum:016x}\"{comma}");
    }

    println!("  }}");
    println!("}}");
}
