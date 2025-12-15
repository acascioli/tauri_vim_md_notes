#[cfg(desktop)]
fn build_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};

    #[cfg(target_os = "macos")]
    let app_submenu = SubmenuBuilder::new(app, "Note Taking")
        .about(None)
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let open_workspace = MenuItemBuilder::with_id("open_workspace", "Open Workspace…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let toggle_explorer = MenuItemBuilder::with_id("toggle_explorer", "Toggle Explorer")
        .accelerator("CmdOrCtrl+E")
        .build(app)?;

    let file_submenu = SubmenuBuilder::new(app, "File")
        .item(&open_workspace)
        .item(&toggle_explorer)
        .separator()
        .close_window()
        .build()?;

    let mut center_window = MenuItemBuilder::with_id("center_window", "Center Window");
    #[cfg(target_os = "macos")]
    {
        // No universal “center window” shortcut exists on macOS; bind one for the app.
        center_window = center_window.accelerator("Cmd+Shift+C");
    }
    #[cfg(not(target_os = "macos"))]
    {
        center_window = center_window.accelerator("CmdOrCtrl+Shift+C");
    }
    let center_window = center_window.build(app)?;

    let window_submenu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .item(&center_window)
        .build()?;

    // Add an explicit fullscreen toggle with the macOS-native accelerator.
    // This is more reliable than relying on the webview catching the keystroke.
    let mut toggle_fullscreen =
        MenuItemBuilder::with_id("toggle_fullscreen", "Toggle Fullscreen");
    #[cfg(target_os = "macos")]
    {
        toggle_fullscreen = toggle_fullscreen.accelerator("Ctrl+Cmd+F");
    }
    #[cfg(not(target_os = "macos"))]
    {
        toggle_fullscreen = toggle_fullscreen.accelerator("F11");
    }
    let toggle_fullscreen = toggle_fullscreen.build(app)?;

    let view_submenu = SubmenuBuilder::new(app, "View")
        .item(&toggle_fullscreen)
        .separator()
        .fullscreen()
        .build()?;

    let mut menu = MenuBuilder::new(app);

    #[cfg(target_os = "macos")]
    {
        menu = menu.item(&app_submenu);
    }

    menu.item(&file_submenu)
        .item(&view_submenu)
        .item(&window_submenu)
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // Enables `@tauri-apps/plugin-global-shortcut` on the frontend.
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build());

    #[cfg(desktop)]
    let builder = builder
        .menu(|app| build_menu(app))
        .on_menu_event(|app, event| {
            use tauri::Emitter;
            use tauri::Manager;
            // Be resilient to window label changes (dev/prod/config drift).
            let window = app
                .get_webview_window("main")
                .or_else(|| app.webview_windows().into_iter().next().map(|(_, w)| w));

            if let Some(window) = window {
                match event.id().as_ref() {
                    "open_workspace" => {
                        let _ = window.emit("menu://open-workspace", ());
                    }
                    "toggle_explorer" => {
                        let _ = window.emit("menu://toggle-explorer", ());
                    }
                    "center_window" => {
                        let _ = window.center();
                        let _ = window.emit("menu://center-window", ());
                    }
                    "toggle_fullscreen" => {
                        if let Ok(is_fullscreen) = window.is_fullscreen() {
                            // On macOS some environments may refuse fullscreen; fall back to maximize.
                            if window.set_fullscreen(!is_fullscreen).is_err() {
                                let is_max = window.is_maximized().unwrap_or(false);
                                if is_max {
                                    let _ = window.unmaximize();
                                } else {
                                    let _ = window.maximize();
                                }
                            }
                        }
                        let _ = window.emit("menu://toggle-fullscreen", ());
                    }
                    _ => {}
                }
            }
        });

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
