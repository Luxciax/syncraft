use serde::Serialize;
use serde_json::Value;
use std::{fs, io::Write, path::PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistentState {
    pub tasks: Option<Value>,
    pub history: Option<Value>,
    pub settings: Option<Value>,
}

fn section_filename(section: &str) -> Result<&'static str, String> {
    match section {
        "tasks" => Ok("tasks.json"),
        "history" => Ok("history.json"),
        "settings" => Ok("settings.json"),
        _ => Err("未知持久化分区。".into()),
    }
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建应用数据目录：{error}"))?;
    Ok(dir)
}

fn read_json(path: PathBuf) -> Option<Value> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn write_json(path: PathBuf, value: &Value) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(value).map_err(|error| error.to_string())?;
    let temp = path.with_extension("json.tmp");
    let mut file =
        fs::File::create(&temp).map_err(|error| format!("无法创建临时状态文件：{error}"))?;
    file.write_all(&bytes)
        .map_err(|error| format!("无法写入状态文件：{error}"))?;
    file.sync_all()
        .map_err(|error| format!("无法同步状态文件：{error}"))?;
    if path.exists() {
        fs::remove_file(&path).map_err(|error| format!("无法替换旧状态文件：{error}"))?;
    }
    fs::rename(&temp, &path).map_err(|error| format!("无法提交状态文件：{error}"))
}

#[tauri::command]
pub fn load_persistent_state(app: AppHandle) -> Result<PersistentState, String> {
    let dir = data_dir(&app)?;
    Ok(PersistentState {
        tasks: read_json(dir.join("tasks.json")),
        history: read_json(dir.join("history.json")),
        settings: read_json(dir.join("settings.json")),
    })
}

#[tauri::command]
pub fn save_persistent_section(
    app: AppHandle,
    section: String,
    value: Value,
) -> Result<(), String> {
    let filename = section_filename(&section)?;
    write_json(data_dir(&app)?.join(filename), &value)
}
