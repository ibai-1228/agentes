// El escritorio es solo un contenedor nativo ligero: toda la lógica vive en la
// misma app web (React + Canvas) que usan la PWA, Android e iOS.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error al iniciar PIXEL WORKERS");
}
