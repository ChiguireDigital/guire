use std::fs;
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use regex::Regex;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

#[cfg(windows)]
use winreg::enums::*;
#[cfg(windows)]
use winreg::RegKey;

/// Backend autocontenido (Hono + UI embebida) generado por scripts/build-sidecar.mjs.
const SERVER_JS: &str = include_str!("../../server/guire-server.mjs");

/// Job Object de Windows con KILL_ON_JOB_CLOSE: cuando el proceso de Güire termina por cualquier vía
/// (incluido `std::process::exit(0)` del actualizador), el handle del job se cierra y Windows mata
/// al sidecar Node, liberando `node.exe` para que el instalador pueda reemplazarlo.
#[cfg(windows)]
mod child_guard {
    use std::ffi::c_void;
    use std::io;
    use std::mem::{size_of, zeroed};
    use std::ptr;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE,
    };

    pub struct ChildGuard(HANDLE);

    // El handle de job sólo se usa en llamadas Win32 seguras para hilos y en Drop.
    unsafe impl Send for ChildGuard {}
    unsafe impl Sync for ChildGuard {}

    impl ChildGuard {
        pub fn attach(pid: u32) -> io::Result<Self> {
            unsafe {
                let job = CreateJobObjectW(ptr::null(), ptr::null());
                if job.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let guard = Self(job);

                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                if SetInformationJobObject(
                    job,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const c_void,
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                ) == 0
                {
                    return Err(io::Error::last_os_error());
                }

                let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
                if process.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let assigned = AssignProcessToJobObject(job, process);
                let err = io::Error::last_os_error();
                CloseHandle(process);
                if assigned == 0 {
                    return Err(err);
                }
                Ok(guard)
            }
        }
    }

    impl Drop for ChildGuard {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }
}

#[derive(Clone, serde::Serialize)]
struct SteamAccount {
    steamid64: String,
    account_name: String,
    persona_name: String,
    most_recent: bool,
    active: bool,
}

fn steam_path() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let key = hkcu.open_subkey("Software\\Valve\\Steam").ok()?;
        let p: String = key.get_value("SteamPath").ok()?;
        Some(PathBuf::from(p.replace('/', "\\")))
    }
    #[cfg(not(windows))]
    {
        None
    }
}

fn active_account_id() -> Option<String> {
    #[cfg(windows)]
    {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let key = hkcu
            .open_subkey("Software\\Valve\\Steam\\ActiveProcess")
            .ok()?;
        let id: u32 = key.get_value("ActiveUser").ok()?;
        if id == 0 {
            return None;
        }
        Some((76561197960265728u64 + id as u64).to_string())
    }
    #[cfg(not(windows))]
    {
        None
    }
}

fn local_accounts() -> Vec<SteamAccount> {
    let mut out: Vec<SteamAccount> = Vec::new();
    let active_id = active_account_id();
    if let Some(sp) = steam_path() {
        for cand in [
            sp.join("config").join("loginusers.vdf"),
            sp.join("loginusers.vdf"),
        ] {
            if cand.exists() {
                if let Ok(txt) = fs::read_to_string(&cand) {
                    let re = Regex::new(r#""(\d{17})"\s*\{([^{}]*)\}"#).unwrap();
                    for cap in re.captures_iter(&txt) {
                        let sid = cap[1].to_string();
                        let body = &cap[2];
                        let field = |k: &str| -> Option<String> {
                            let r = Regex::new(&format!(r#""{}"\s+"([^"]*)""#, regex::escape(k))).unwrap();
                            r.captures(body).map(|c| c[1].to_string())
                        };
                        let persona = field("PersonaName").unwrap_or_default();
                        let account = field("AccountName").unwrap_or_default();
                        let most = field("MostRecent").unwrap_or_default() == "1";
                        let active = active_id.as_deref() == Some(sid.as_str());
                        out.push(SteamAccount {
                            steamid64: sid,
                            account_name: account,
                            persona_name: persona,
                            most_recent: most,
                            active,
                        });
                    }
                }
                break;
            }
        }
    }
    out.sort_by(|a, b| b.most_recent.cmp(&a.most_recent));
    out
}

fn running_game_name() -> Option<String> {
    #[cfg(windows)]
    {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let apps = hkcu.open_subkey("Software\\Valve\\Steam\\Apps").ok()?;
        let mut found_appid: Option<u32> = None;
        for sub in apps.enum_keys().flatten() {
            if let Ok(k) = apps.open_subkey(&sub) {
                let running: Option<u32> = k.get_value("Running").ok();
                if running == Some(1) {
                    if let Ok(id) = sub.parse::<u32>() {
                        found_appid = Some(id);
                        break;
                    }
                }
            }
        }
        let appid = found_appid?;
        return game_name(appid).or(Some(format!("App {}", appid)));
    }
    #[cfg(not(windows))]
    {
        None
    }
}

fn game_name(appid: u32) -> Option<String> {
    let sp = steam_path()?;
    let mut manifests = vec![sp
        .join("steamapps")
        .join(format!("appmanifest_{}.acf", appid))];
    if let Ok(txt) = fs::read_to_string(sp.join("steamapps").join("libraryfolders.vdf")) {
        let re = Regex::new(r#""path"\s+"([^"]+)""#).unwrap();
        for c in re.captures_iter(&txt) {
            let p = c[1].replace("\\\\", "\\");
            manifests.push(
                PathBuf::from(p)
                    .join("steamapps")
                    .join(format!("appmanifest_{}.acf", appid)),
            );
        }
    }
    for m in manifests {
        if let Ok(txt) = fs::read_to_string(&m) {
            let re = Regex::new(r#""name"\s+"([^"]+)""#).unwrap();
            if let Some(c) = re.captures(&txt) {
                return Some(c[1].to_string());
            }
        }
    }
    None
}

fn status_text() -> String {
    let accounts = local_accounts();
    let active = accounts
        .iter()
        .find(|a| a.active)
        .or_else(|| accounts.iter().find(|a| a.most_recent));
    match (active, running_game_name()) {
        (Some(acc), Some(game)) => {
            let name = if acc.persona_name.is_empty() {
                acc.account_name.clone()
            } else {
                acc.persona_name.clone()
            };
            format!("{} · Jugando a {}", name, game)
        }
        (Some(acc), None) => {
            let name = if acc.persona_name.is_empty() {
                acc.account_name.clone()
            } else {
                acc.persona_name.clone()
            };
            format!("{} · Steam conectado", name)
        }
        (None, _) => "Steam no está abierto".to_string(),
    }
}

fn api_ready(port: u16) -> bool {
    let addr = format!("127.0.0.1:{}", port).parse().unwrap();
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(8787)
}

/// Carpeta de datos de la app instalada: %LOCALAPPDATA%\Guire\data (SQLite, sesión, nube y logs).
/// En desarrollo se puede sobrescribir con GUIRE_DATA_DIR.
fn data_dir(app: &AppHandle) -> PathBuf {
    if let Ok(v) = std::env::var("GUIRE_DATA_DIR") {
        if !v.trim().is_empty() {
            return PathBuf::from(v);
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        if !local.trim().is_empty() {
            return PathBuf::from(local).join("Guire").join("data");
        }
    }
    app.path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("Guire").join("data"))
}

fn append_log(log_path: &Path, line: &str) {
    if let Ok(mut f) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
    {
        let _ = writeln!(f, "{}", line.trim_end());
    }
}

struct BackendState {
    child: Mutex<Option<CommandChild>>,
    #[cfg(windows)]
    _job_guard: Option<child_guard::ChildGuard>,
}

impl BackendState {
    fn new(child: CommandChild, #[cfg(windows)] job_guard: Option<child_guard::ChildGuard>) -> Self {
        Self {
            child: Mutex::new(Some(child)),
            #[cfg(windows)]
            _job_guard: job_guard,
        }
    }

    fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(child) = guard.take() {
                let _ = child.kill();
            }
        }
    }
}

/// Arranca el motor local incluido en la app (Node sidecar + backend Hono + SQLite).
fn start_backend(app: &AppHandle) -> Result<(String, BackendState), String> {
    let dir = data_dir(app);
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta de datos: {e}"))?;

    let server_dir = dir.join("server");
    fs::create_dir_all(&server_dir)
        .map_err(|e| format!("No se pudo crear la carpeta del servidor: {e}"))?;
    let script = server_dir.join("guire-server.mjs");
    let needs_write = fs::read_to_string(&script)
        .map(|s| s != SERVER_JS)
        .unwrap_or(true);
    if needs_write {
        fs::write(&script, SERVER_JS)
            .map_err(|e| format!("No se pudo escribir el motor local: {e}"))?;
    }

    let log_path = dir.join("backend.log");
    if let Ok(meta) = fs::metadata(&log_path) {
        if meta.len() > 1_500_000 {
            let _ = fs::write(&log_path, "");
        }
    }
    append_log(&log_path, "--- Iniciando Güire ---");

    let port = free_port();
    let base_url = format!("http://127.0.0.1:{}", port);
    let sidecar = app
        .shell()
        .sidecar("node")
        .map_err(|e| format!("No se encontró el motor Node incluido: {e}"))?;
    let cmd = sidecar
        .arg(script.to_string_lossy().to_string())
        .env("GUIRE_DATA_DIR", dir.to_string_lossy().to_string())
        .env("GUIRE_PORT", port.to_string())
        .env("GUIRE_HOST", "127.0.0.1");

    let (mut rx, child) = cmd
        .spawn()
        .map_err(|e| format!("No se pudo iniciar el motor local: {e}"))?;

    #[cfg(windows)]
    let job_guard = match child_guard::ChildGuard::attach(child.pid()) {
        Ok(guard) => Some(guard),
        Err(e) => {
            append_log(
                &log_path,
                &format!("[aviso] no se pudo adjuntar el Job Object al motor local: {e}"),
            );
            None
        }
    };

    let log_for_task = log_path.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    append_log(&log_for_task, &String::from_utf8_lossy(&bytes));
                }
                CommandEvent::Stderr(bytes) => {
                    append_log(
                        &log_for_task,
                        &format!("[stderr] {}", String::from_utf8_lossy(&bytes)),
                    );
                }
                CommandEvent::Error(err) => {
                    append_log(&log_for_task, &format!("[error] {}", err));
                }
                CommandEvent::Terminated(payload) => {
                    append_log(
                        &log_for_task,
                        &format!("[terminado] código {:?}", payload.code),
                    );
                }
                _ => {}
            }
        }
    });

    for _ in 0..75 {
        if api_ready(port) {
            return Ok((
                base_url,
                BackendState::new(child, #[cfg(windows)] job_guard),
            ));
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let _ = child.kill();
    Err("El motor local no respondió a tiempo.".to_string())
}

struct Quitting(AtomicBool);

fn autostart_pref_path(app: &AppHandle) -> PathBuf {
    data_dir(app).join("autostart.json")
}

fn autostart_disabled_by_user(app: &AppHandle) -> bool {
    fs::read_to_string(autostart_pref_path(app))
        .map(|s| s.contains("\"disabledByUser\":true"))
        .unwrap_or(false)
}

fn set_autostart_disabled_by_user(app: &AppHandle, disabled: bool) {
    let _ = fs::create_dir_all(data_dir(app));
    let body = if disabled {
        "{\"disabledByUser\":true}"
    } else {
        "{\"disabledByUser\":false}"
    };
    let _ = fs::write(autostart_pref_path(app), body);
}

/// Activa el inicio con Windows la primera vez que se abre Güire (o si nunca se desactivó desde la bandeja).
/// Si el usuario lo desactivó explícitamente, se respeta esa preferencia.
fn ensure_autostart_default(app: &AppHandle) -> bool {
    let al = app.autolaunch();
    if al.is_enabled().unwrap_or(false) {
        return true;
    }
    if autostart_disabled_by_user(app) {
        return false;
    }
    match al.enable() {
        Ok(_) => true,
        Err(e) => {
            eprintln!("[Güire] no se pudo activar el inicio con Windows: {e}");
            false
        }
    }
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn get_steam_accounts() -> Vec<SteamAccount> {
    local_accounts()
}

#[tauri::command]
fn get_steam_status() -> String {
    status_text()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Quitting(AtomicBool::new(false)))
        .setup(|app| {
            let handle = app.handle().clone();

            // Motor local incluido: Node sidecar + backend Hono + SQLite en %LOCALAPPDATA%\Guire\data.
            // Si falla, se muestra la página de diagnóstico de apps/desktop/ui/index.html.
            let window_url = match start_backend(&handle) {
                Ok((url, state)) => {
                    app.manage(state);
                    WebviewUrl::External(url.parse().unwrap())
                }
                Err(err) => {
                    eprintln!("[Güire] {}", err);
                    let _ = fs::create_dir_all(data_dir(&handle));
                    let _ = fs::write(data_dir(&handle).join("backend-error.txt"), &err);
                    WebviewUrl::App(PathBuf::from("index.html"))
                }
            };

            // Ventana principal: se crea oculta y se muestra desde la bandeja
            let win = WebviewWindowBuilder::new(app, "main", window_url)
            .title("Güire")
            .icon(app.default_window_icon().unwrap().clone())?
            .inner_size(1200.0, 740.0)
            .min_inner_size(1024.0, 660.0)
            .decorations(false)
            .center()
            .visible(false)
            .build()?;

            let win_close = win.clone();
            win.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = win_close.hide();
                }
            });

            let status = MenuItem::with_id(app, "status", status_text(), false, None::<&str>)?;
            let open = MenuItem::with_id(app, "open", "Abrir Güire", true, None::<&str>)?;
            let sync = MenuItem::with_id(app, "open_sync", "Abrir y sincronizar", true, None::<&str>)?;
            // Por defecto Güire se inicia con Windows en segundo plano para registrar las horas de Steam.
            let auto_on = ensure_autostart_default(&handle);
            let autostart = CheckMenuItem::with_id(
                app,
                "autostart",
                "Iniciar con Windows",
                true,
                auto_on,
                None::<&str>,
            )?;
            let autostart_item = autostart.clone();
            let quit = MenuItem::with_id(app, "quit", "Salir de Güire", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let sep3 = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(
                app,
                &[&status, &sep1, &open, &sync, &sep2, &autostart, &sep3, &quit],
            )?;

            let status_item = status.clone();
            let _tray = TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Güire")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "open" | "open_sync" => show_main(app),
                    "autostart" => {
                        let al = app.autolaunch();
                        let now_enabled = if al.is_enabled().unwrap_or(false) {
                            let _ = al.disable();
                            set_autostart_disabled_by_user(app, true);
                            false
                        } else {
                            let _ = al.enable();
                            set_autostart_disabled_by_user(app, false);
                            true
                        };
                        let _ = autostart_item.set_checked(now_enabled);
                    }
                    "quit" => {
                        if let Some(state) = app.try_state::<Quitting>() {
                            state.0.store(true, Ordering::SeqCst);
                        }
                        if let Some(backend) = app.try_state::<BackendState>() {
                            backend.stop();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) {
                                let _ = w.hide();
                            } else {
                                show_main(app);
                            }
                        }
                    }
                })
                .build(app)?;

            // Al abrir Güire manualmente se muestra la ventana; con "--minimized" (autostart) queda en la bandeja.
            let start_minimized = std::env::args().any(|a| a == "--minimized");
            if !start_minimized {
                show_main(&handle);
            }

            // Hilo que actualiza el estado de Steam en la bandeja cada 5 segundos
            let tray_app = handle.clone();
            std::thread::spawn(move || {
                let mut last = String::new();
                loop {
                    let txt = status_text();
                    if txt != last {
                        last = txt.clone();
                        let _ = status_item.set_text(txt.clone());
                        if let Some(tray) = tray_app.tray_by_id("main") {
                            let _ = tray.set_tooltip(Some(format!("Güire · {}", txt)));
                        }
                    }
                    std::thread::sleep(Duration::from_secs(5));
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_steam_accounts, get_steam_status])
        .build(tauri::generate_context!())
        .expect("error al ejecutar Güire")
        .run(|app, event| match event {
            RunEvent::ExitRequested { .. } | RunEvent::Exit => {
                if let Some(backend) = app.try_state::<BackendState>() {
                    backend.stop();
                }
            }
            _ => {}
        });
}
