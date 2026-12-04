use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use tower::ServiceExt;

use super::bridge::{BridgeReply, BridgeRequest, ToolCall, WebviewToolBridge};
use super::config::{McpServerExposure, McpServerStartRequest};
use super::instructions::ServerInstructions;
use super::runtime::router;

fn answering_bridge(answer: fn(&BridgeRequest) -> BridgeReply) -> Arc<WebviewToolBridge> {
    let (sender, mut receiver) = mpsc::unbounded_channel::<BridgeRequest>();
    let bridge = Arc::new(WebviewToolBridge::new(move |request| {
        sender
            .send(request.clone())
            .map_err(|error| error.to_string())
    }));
    let responder = Arc::clone(&bridge);

    tokio::spawn(async move {
        while let Some(request) = receiver.recv().await {
            let request_id = match &request {
                BridgeRequest::ListTools { request_id } => request_id.clone(),
                BridgeRequest::CallTool { request_id, .. } => request_id.clone(),
                BridgeRequest::CancelCall { .. } => continue,
            };
            responder.resolve(&request_id, answer(&request));
        }
    });

    bridge
}

fn echo_webview(request: &BridgeRequest) -> BridgeReply {
    match request {
        BridgeRequest::ListTools { .. } => BridgeReply::Ok {
            value: json!([{
                "name": "get_project_context",
                "description": "Project context",
                "inputSchema": { "type": "object", "properties": {} }
            }]),
        },
        BridgeRequest::CallTool {
            name, arguments, ..
        } => BridgeReply::Ok {
            value: json!({
                "content": [{ "type": "text", "text": format!("{name} {arguments}") }],
                "isError": false
            }),
        },
        BridgeRequest::CancelCall { .. } => BridgeReply::Ok { value: Value::Null },
    }
}

fn start_request(exposure: McpServerExposure) -> McpServerStartRequest {
    McpServerStartRequest {
        exposure,
        port: 7430,
        instructions: "Use NoDAW tools.".into(),
    }
}

fn legacy_post(body: Value) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri("/mcp")
        .header("host", "127.0.0.1:7430")
        .header("content-type", "application/json")
        .header("accept", "application/json, text/event-stream")
        .header("mcp-protocol-version", "2025-06-18")
        .body(Body::from(body.to_string()))
        .expect("request")
}

async fn json_body(response: axum::response::Response) -> Value {
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();

    serde_json::from_slice(&bytes).expect("json body")
}

#[tokio::test]
async fn bridge_round_trips_a_tool_call() {
    let bridge = answering_bridge(echo_webview);
    let value = bridge
        .call_tool(ToolCall {
            name: "get_layer".into(),
            arguments: json!({ "layerId": "door" }),
            client_name: None,
            remote: false,
        })
        .await
        .expect("reply");

    assert_eq!(
        value["content"][0]["text"],
        json!("get_layer {\"layerId\":\"door\"}")
    );
    assert_eq!(bridge.pending_count(), 0);
}

#[tokio::test]
async fn bridge_reports_webview_failures() {
    let bridge = answering_bridge(|_| BridgeReply::Failed {
        message: "no project is open".into(),
    });

    assert_eq!(bridge.list_tools().await, Err("no project is open".into()));
    assert_eq!(bridge.pending_count(), 0);
}

#[tokio::test]
async fn bridge_cleans_up_when_the_webview_is_unreachable() {
    let bridge = WebviewToolBridge::new(|_| Err("window closed".into()));

    assert_eq!(bridge.list_tools().await, Err("window closed".into()));
    assert_eq!(bridge.pending_count(), 0);
    assert!(!bridge.resolve("mcp-1", BridgeReply::Ok { value: Value::Null }));
}

#[test]
fn start_request_rejects_privileged_ports() {
    let mut request = start_request(McpServerExposure::Loopback);
    request.port = 80;

    assert!(request.validate().is_err());
}

#[tokio::test]
async fn legacy_initialize_advertises_tools_and_instructions() {
    let app = router(
        answering_bridge(echo_webview),
        ServerInstructions::new("Use NoDAW tools."),
        &start_request(McpServerExposure::Loopback),
        CancellationToken::new(),
    );
    let response = app
        .oneshot(legacy_post(json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": { "name": "test-client", "version": "1.0.0" }
            }
        })))
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::OK);

    let body = json_body(response).await;
    assert_eq!(body["result"]["serverInfo"]["name"], json!("nodaw"));
    assert_eq!(body["result"]["instructions"], json!("Use NoDAW tools."));
    assert!(body["result"]["capabilities"]["tools"].is_object());
}

#[tokio::test]
async fn legacy_tools_list_comes_from_the_webview() {
    let app = router(
        answering_bridge(echo_webview),
        ServerInstructions::new("Use NoDAW tools."),
        &start_request(McpServerExposure::Loopback),
        CancellationToken::new(),
    );
    let response = app
        .oneshot(legacy_post(
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        ))
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::OK);

    let body = json_body(response).await;
    assert_eq!(
        body["result"]["tools"][0]["name"],
        json!("get_project_context")
    );
}

#[tokio::test]
async fn browser_origins_are_refused() {
    let app = router(
        answering_bridge(echo_webview),
        ServerInstructions::new("Use NoDAW tools."),
        &start_request(McpServerExposure::Loopback),
        CancellationToken::new(),
    );
    let mut request = legacy_post(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" }));
    request
        .headers_mut()
        .insert("origin", "http://evil.example".parse().expect("header"));
    let response = app.oneshot(request).await.expect("response");

    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn loopback_exposure_refuses_foreign_hosts() {
    let app = router(
        answering_bridge(echo_webview),
        ServerInstructions::new("Use NoDAW tools."),
        &start_request(McpServerExposure::Loopback),
        CancellationToken::new(),
    );
    let mut request = legacy_post(json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/list" }));
    request
        .headers_mut()
        .insert("host", "rebind.example:7430".parse().expect("header"));
    let response = app.oneshot(request).await.expect("response");

    assert_ne!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn modern_stateless_tool_call_reaches_the_webview() {
    let app = router(
        answering_bridge(echo_webview),
        ServerInstructions::new("Use NoDAW tools."),
        &start_request(McpServerExposure::Loopback),
        CancellationToken::new(),
    );
    let body = json!({
        "jsonrpc": "2.0",
        "id": 5,
        "method": "tools/call",
        "params": {
            "name": "get_project_context",
            "arguments": {},
            "_meta": {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientInfo": { "name": "modern-client", "version": "1.0.0" },
                "io.modelcontextprotocol/clientCapabilities": {}
            }
        }
    });
    let request = Request::builder()
        .method("POST")
        .uri("/mcp")
        .header("host", "127.0.0.1:7430")
        .header("content-type", "application/json")
        .header("accept", "application/json, text/event-stream")
        .header("mcp-protocol-version", "2026-07-28")
        .header("mcp-method", "tools/call")
        .header("mcp-name", "get_project_context")
        .body(Body::from(body.to_string()))
        .expect("request");
    let response = app.oneshot(request).await.expect("response");

    assert_eq!(response.status(), StatusCode::OK);

    let body = json_body(response).await;
    assert_eq!(body["result"]["resultType"], json!("complete"));
    assert_eq!(
        body["result"]["content"][0]["text"],
        json!("get_project_context {}")
    );
}

#[tokio::test]
async fn bridge_tells_the_webview_when_a_client_abandons_a_call() {
    let (sender, mut receiver) = mpsc::unbounded_channel::<BridgeRequest>();
    let bridge = Arc::new(WebviewToolBridge::new(move |request| {
        sender
            .send(request.clone())
            .map_err(|error| error.to_string())
    }));
    let calling = Arc::clone(&bridge);
    let call = tokio::spawn(async move {
        calling
            .call_tool(ToolCall {
                name: "listen".into(),
                arguments: json!({}),
                client_name: None,
                remote: false,
            })
            .await
    });

    let Some(BridgeRequest::CallTool { request_id, .. }) = receiver.recv().await else {
        panic!("expected the call");
    };

    call.abort();

    assert_eq!(
        receiver.recv().await,
        Some(BridgeRequest::CancelCall { request_id })
    );
    assert_eq!(bridge.pending_count(), 0);
}
