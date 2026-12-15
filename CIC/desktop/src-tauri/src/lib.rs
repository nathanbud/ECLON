mod files;

use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

/// Kept thin on purpose: every rule is on the CIC server. The desktop side only saves files to Desktop\CIC_System and opens them.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
      }
    }))
    .plugin(
      tauri_plugin_window_state::Builder::default()
        .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
        .build(),
    )
    .plugin(
      tauri_plugin_log::Builder::default()
        .level(if cfg!(debug_assertions) { log::LevelFilter::Info } else { log::LevelFilter::Warn })
        .max_file_size(2_000_000)
        .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(5))
        .build(),
    )
    .invoke_handler(tauri::generate_handler![files::save_to_cic_folder, files::open_saved_file])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
