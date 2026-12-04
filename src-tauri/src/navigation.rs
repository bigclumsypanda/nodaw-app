use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime, Url, Webview,
};

pub fn guard<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("navigation-guard")
        .on_navigation(|webview, url| is_app_page(webview, url))
        .build()
}

fn is_app_page<R: Runtime>(webview: &Webview<R>, url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "about" => true,
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost") || is_dev_server(webview, url)
        }
        _ => false,
    }
}

fn is_dev_server<R: Runtime>(webview: &Webview<R>, url: &Url) -> bool {
    cfg!(debug_assertions)
        && webview
            .config()
            .build
            .dev_url
            .as_ref()
            .is_some_and(|dev| dev.origin() == url.origin())
}
