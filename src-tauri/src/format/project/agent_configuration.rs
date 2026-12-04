use crate::format::error::OpenError;
use serde::Deserialize;
use std::collections::HashSet;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AgentConfiguration {
    instructions: Instructions,
    skills_enabled: bool,
    #[serde(default)]
    skill_choices: Vec<Choice>,
    #[serde(default)]
    mcp_choices: Vec<Choice>,
    #[serde(default)]
    interactions: Option<Interactions>,
    #[serde(default)]
    skills: Vec<Skill>,
    #[serde(default)]
    mcp_servers: Vec<McpServer>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Choice {
    id: String,
    name: String,
    enabled: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Interactions {
    questions: bool,
    sound_choices: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Instructions {
    markdown: String,
    enabled: bool,
    updated_at: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Skill {
    id: String,
    name: String,
    description: String,
    body_markdown: String,
    enabled: bool,
    position: u64,
    created_at: String,
    updated_at: String,
    resources: Vec<Resource>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Resource {
    relative_path: String,
    content: String,
    content_type: String,
    created_at: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct McpServer {
    id: String,
    stable_key: String,
    display_name: String,
    url: String,
    enabled: bool,
    transport_policy: String,
    auth_mode: String,
    secret_ref: Option<String>,
    timeout_ms: u64,
    allowed_tools: Option<Vec<String>>,
    denied_tools: Vec<String>,
    created_at: String,
    updated_at: String,
}
fn invalid(message: impl Into<String>) -> OpenError {
    OpenError::schema_issue("agentConfiguration", message)
}
fn text(value: &str, limit: usize) -> Result<(), OpenError> {
    if value.encode_utf16().count() > limit {
        return Err(invalid("oversized portable text"));
    }
    Ok(())
}
fn unique<'a>(values: impl Iterator<Item = &'a str>) -> Result<(), OpenError> {
    let mut seen = HashSet::new();
    for value in values {
        if !seen.insert(value) {
            return Err(invalid("duplicate portable identity"));
        }
    }
    Ok(())
}
pub fn validate(value: &serde_json::Value) -> Result<(), OpenError> {
    let config: AgentConfiguration = serde_json::from_value(value.clone())
        .map_err(|error| invalid(format!("invalid portable metadata: {error}")))?;
    text(&config.instructions.markdown, 131072)?;
    if let Some(updated_at) = &config.instructions.updated_at {
        text(updated_at, 131072)?;
    }
    let _ = (config.skills_enabled, config.instructions.enabled);
    if let Some(interactions) = &config.interactions {
        let _ = (interactions.questions, interactions.sound_choices);
    }
    if config.skills.len() > 128 || config.mcp_servers.len() > 16 {
        return Err(invalid("too many skills or MCP servers"));
    }
    if config.skill_choices.len() > 512 || config.mcp_choices.len() > 128 {
        return Err(invalid("too many agent library choices"));
    }
    for choices in [&config.skill_choices, &config.mcp_choices] {
        unique(choices.iter().map(|choice| choice.id.as_str()))?;
        for choice in choices {
            text(&choice.id, 128)?;
            text(&choice.name, 128)?;
            let _ = choice.enabled;
        }
    }
    unique(config.skills.iter().map(|skill| skill.id.as_str()))?;
    unique(config.skills.iter().map(|skill| skill.name.as_str()))?;
    unique(config.mcp_servers.iter().map(|server| server.id.as_str()))?;
    unique(
        config
            .mcp_servers
            .iter()
            .map(|server| server.stable_key.as_str()),
    )?;
    for skill in &config.skills {
        validate_skill(skill)?;
    }
    for server in &config.mcp_servers {
        validate_server(server)?;
    }
    Ok(())
}
fn validate_skill(skill: &Skill) -> Result<(), OpenError> {
    text(&skill.id, 128)?;
    text(&skill.name, 128)?;
    text(&skill.description, 1024)?;
    text(&skill.body_markdown, 131072)?;
    text(&skill.created_at, 128)?;
    text(&skill.updated_at, 128)?;
    let _ = skill.enabled;
    if skill.position > 9_007_199_254_740_991 || skill.resources.len() > 32 {
        return Err(invalid("invalid skill position or resource count"));
    }
    unique(
        skill
            .resources
            .iter()
            .map(|resource| resource.relative_path.as_str()),
    )?;
    for resource in &skill.resources {
        let path = &resource.relative_path;
        text(path, 255)?;
        if path.is_empty()
            || path.contains(['\\', ':'])
            || path
                .split('/')
                .any(|segment| matches!(segment, "" | "." | ".."))
        {
            return Err(invalid("invalid skill resource path"));
        }
        text(&resource.content, 131072)?;
        text(&resource.content_type, 128)?;
        text(&resource.created_at, 128)?;
    }
    Ok(())
}
fn tool_names(values: &[String]) -> Result<(), OpenError> {
    if values.len() > 128 {
        return Err(invalid("too many MCP tool names"));
    }
    for name in values {
        text(name, 128)?;
    }
    Ok(())
}
fn validate_server(server: &McpServer) -> Result<(), OpenError> {
    text(&server.id, 128)?;
    text(&server.stable_key, 128)?;
    text(&server.display_name, 128)?;
    text(&server.url, 2048)?;
    text(&server.created_at, 128)?;
    text(&server.updated_at, 128)?;
    if let Some(secret_ref) = &server.secret_ref {
        text(secret_ref, 131072)?;
    }
    let _ = server.enabled;
    if !["streamable-http", "legacy-sse-fallback"].contains(&server.transport_policy.as_str())
        || !["none", "bearer", "oauth"].contains(&server.auth_mode.as_str())
        || server.timeout_ms > 9_007_199_254_740_991
    {
        return Err(invalid("invalid MCP policy"));
    }
    let url = url::Url::parse(&server.url).map_err(|_| invalid("invalid MCP URL"))?;
    if !["http", "https"].contains(&url.scheme())
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid(
            "MCP URL must be HTTP(S) without embedded credentials",
        ));
    }
    if let Some(tools) = &server.allowed_tools {
        tool_names(tools)?;
    }
    tool_names(&server.denied_tools)
}

#[cfg(test)]
mod tests {
    use super::validate;
    use serde_json::json;

    fn instructions() -> serde_json::Value {
        json!({ "markdown": "", "enabled": true, "updatedAt": null })
    }

    #[test]
    fn a_project_names_its_choices_of_the_shared_library() {
        let config = json!({
            "instructions": instructions(),
            "skillsEnabled": true,
            "skillChoices": [{ "id": "s-1", "name": "lofi", "enabled": false }],
            "mcpChoices": [{ "id": "m-1", "name": "web", "enabled": true }],
            "interactions": { "questions": true, "soundChoices": false },
        });

        assert!(validate(&config).is_ok());
    }

    #[test]
    fn the_assistants_ways_of_asking_name_both_switches() {
        let config = json!({
            "instructions": instructions(),
            "skillsEnabled": true,
            "interactions": { "questions": true },
        });

        assert!(validate(&config).is_err());
    }

    #[test]
    fn a_file_made_before_the_library_still_opens_with_its_own_entries() {
        let config = json!({
            "instructions": instructions(),
            "skillsEnabled": true,
            "skills": [],
            "mcpServers": [{
                "id": "m-1", "stableKey": "web", "displayName": "Web", "url": "https://example.com/mcp",
                "enabled": true, "transportPolicy": "streamable-http", "authMode": "none", "secretRef": null,
                "timeoutMs": 30000, "allowedTools": null, "deniedTools": [],
                "createdAt": "2026-10-01T00:00:00.000Z", "updatedAt": "2026-10-01T00:00:00.000Z"
            }],
        });

        assert!(validate(&config).is_ok());
    }

    #[test]
    fn a_choice_names_each_entry_once() {
        let choice = json!({ "id": "s-1", "name": "lofi", "enabled": true });
        let config = json!({
            "instructions": instructions(),
            "skillsEnabled": true,
            "skillChoices": [choice.clone(), choice],
            "mcpChoices": [],
        });

        assert!(validate(&config).is_err());
    }
}
