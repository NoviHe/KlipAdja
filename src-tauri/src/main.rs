#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() -> anyhow::Result<()> {
    let paths = klipadja_server::config::AppPaths::discover()?;
    let webview_data_dir = paths.data_dir.join("webview2");
    std::fs::create_dir_all(&webview_data_dir)?;

    #[cfg(debug_assertions)]
    let (dev_url, bind_port) = {
        let dev = std::env::var("KLIPADJA_DEV_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let port = if dev.is_some() {
            std::env::var("KLIPADJA_PORT")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(8787)
        } else {
            0
        };
        (dev, port)
    };
    #[cfg(not(debug_assertions))]
    let (dev_url, bind_port): (Option<String>, u16) = (None, 0);

    let rt = tokio::runtime::Runtime::new()?;
    let (addr, _server_handle) = rt.block_on(klipadja_server::start_server(bind_port))?;
    let url = dev_url.unwrap_or_else(|| format!("http://{addr}"));

    tauri::Builder::default()
        .setup(move |app| {
            let parsed: tauri::Url = url.parse()?;
            #[allow(unused_mut)]
            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
                .data_directory(webview_data_dir.clone())
                .title("KlipAdja Studio")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 680.0);

            #[cfg(target_os = "windows")]
            {
                use tauri::window::{Effect, EffectsBuilder};
                builder = builder.effects(EffectsBuilder::new().effect(Effect::Mica).build());
            }

            builder.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())?;

    Ok(())
}
