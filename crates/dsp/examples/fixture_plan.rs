fn main() {
    let plan = nodaw_dsp::testing::fixture_plan();
    let json = serde_json::to_string(&plan).expect("fixture plan serializes");

    println!("{json}");
}
