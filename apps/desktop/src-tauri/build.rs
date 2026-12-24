fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&[
                "open_external", "open_data_folder", "set_widget_logged_in",
                "get_autostart", "set_autostart",
                "update_check", "update_install", "relaunch_app",
            ])),
    )
    .expect("failed to run tauri-build");
}
