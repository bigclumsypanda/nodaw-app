use std::sync::Arc;

use rmcp::model::{
    CacheScope, CallToolRequestParams, CallToolResponse, CallToolResult, Implementation,
    ListToolsResult, PaginatedRequestParams, ResultType, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData as McpError, RoleServer, ServerHandler};
use serde_json::Value;

use super::bridge::{ToolCall, WebviewToolBridge};

const SERVER_NAME: &str = "nodaw";

const SERVER_TITLE: &str = "NoDAW";

#[derive(Clone)]
pub struct NoDawMcpServer {
    bridge: Arc<WebviewToolBridge>,
    instructions: Arc<str>,
}

impl NoDawMcpServer {
    pub fn new(bridge: Arc<WebviewToolBridge>, instructions: Arc<str>) -> Self {
        Self {
            bridge,
            instructions,
        }
    }
}

impl ServerHandler for NoDawMcpServer {
    fn get_info(&self) -> ServerConfig {
        let mut server_info = Implementation::new(SERVER_NAME, env!("CARGO_PKG_VERSION"));
        server_info.title = Some(SERVER_TITLE.into());

        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(server_info)
            .with_instructions(self.instructions.to_string())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, McpError> {
        let value = self.bridge.list_tools().await.map_err(internal_error)?;
        let tools: Vec<Tool> = serde_json::from_value(value)
            .map_err(|error| internal_error(format!("invalid tool list from NoDAW: {error}")))?;

        Ok(ListToolsResult::with_all_items(tools)
            .with_ttl_ms(0)
            .with_cache_scope(CacheScope::Private))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, McpError> {
        let call = ToolCall {
            name: request.name.to_string(),
            arguments: request
                .arguments
                .map(Value::Object)
                .unwrap_or(Value::Object(Default::default())),
            client_name: context.meta.client_info().map(|client| client.name),
            remote: remote(&context),
        };
        let value = tokio::select! {
            value = self.bridge.call_tool(call) => value.map_err(internal_error)?,
            () = context.ct.cancelled() => return Err(internal_error("the client canceled the call")),
        };
        let mut result: CallToolResult = serde_json::from_value(value)
            .map_err(|error| internal_error(format!("invalid tool result from NoDAW: {error}")))?;
        result.result_type = Some(ResultType::COMPLETE);

        Ok(result.into())
    }
}

fn remote(context: &RequestContext<RoleServer>) -> bool {
    context
        .extensions
        .get::<axum::http::request::Parts>()
        .and_then(|parts| {
            parts
                .extensions
                .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
        })
        .is_some_and(|info| !info.0.ip().is_loopback())
}

fn internal_error(message: impl Into<String>) -> McpError {
    McpError::internal_error(message.into(), None)
}
