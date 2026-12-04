use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Aesthetics {
    pub quality: f32,
    pub complexity: f32,
    pub enjoyment: f32,
    pub usefulness: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Similarity {
    pub text: String,
    pub score: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerceptualScores {
    pub aesthetics: Aesthetics,
    pub similarity: Vec<Similarity>,
}
