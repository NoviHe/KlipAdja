#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() -> anyhow::Result<()> {
    let rt = tokio::runtime::Runtime::new()?;
    let (addr, _server_handle) = rt.block_on(klipadja_server::start_server(0))?;
    let url = format!("http://{addr}");

    tauri::Builder::default()
        .setup(move |app| {
            let parsed: tauri::Url = url.parse()?;
            #[allow(unused_mut)]
            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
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
