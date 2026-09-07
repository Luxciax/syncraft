use chrono::{DateTime, Duration, Local};
use cron_lite::Schedule;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    sync::Mutex,
    thread,
    time::Duration as StdDuration,
};
use tauri::{AppHandle, Emitter, Manager};

const SCHEDULER_EVENT: &str = "syncraft-schedule-due";
const TICK_SECONDS: u64 = 15;
const MISSED_GRACE_SECONDS: i64 = 75;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerSchedule {
    pub kind: String,
    pub interval_seconds: Option<u64>,
    pub time: Option<String>,
    #[serde(default)]
    pub weekdays: Vec<u32>,
    pub day_of_month: Option<u32>,
    pub cron: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerTask {
    pub task_id: String,
    pub name: String,
    pub enabled: bool,
    pub run_missed: bool,
    #[serde(default)]
    pub pause_on_battery: bool,
    pub schedule: SchedulerSchedule,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerEntryStatus {
    pub task_id: String,
    pub next_run_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerStatus {
    pub paused: bool,
    pub entries: Vec<SchedulerEntryStatus>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScheduleDueEvent {
    task_id: String,
    reason: String,
    scheduled_at: String,
}

#[derive(Debug, Serialize, Deserialize, Default)]
struct PersistedScheduler {
    #[serde(default)]
    tasks: Vec<SchedulerTask>,
    #[serde(default)]
    paused: bool,
    #[serde(default)]
    next_due: HashMap<String, i64>,
}

#[derive(Debug, Default)]
struct SchedulerInner {
    tasks: HashMap<String, SchedulerTask>,
    next_due: HashMap<String, i64>,
    paused: bool,
    startup_fired: HashSet<String>,
    login_fired: HashSet<String>,
    deferred_power: HashMap<String, String>,
}

pub struct SchedulerState {
    inner: Mutex<SchedulerInner>,
    launched_from_login: bool,
}

impl SchedulerState {
    pub fn new(launched_from_login: bool) -> Self {
        Self {
            inner: Mutex::new(SchedulerInner::default()),
            launched_from_login,
        }
    }

    pub fn is_paused(&self) -> bool {
        self.inner.lock().map(|inner| inner.paused).unwrap_or(false)
    }
}

fn scheduler_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位调度数据目录：{error}"))?;
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建调度数据目录：{error}"))?;
    Ok(dir.join("scheduler.json"))
}

fn persist(app: &AppHandle, inner: &SchedulerInner) -> Result<(), String> {
    let payload = PersistedScheduler {
        tasks: inner.tasks.values().cloned().collect(),
        paused: inner.paused,
        next_due: inner.next_due.clone(),
    };
    let json = serde_json::to_vec_pretty(&payload).map_err(|error| error.to_string())?;
    fs::write(scheduler_path(app)?, json).map_err(|error| format!("无法保存调度状态：{error}"))
}

fn parse_clock(value: Option<&str>) -> Option<(u32, u32)> {
    let mut parts = value?.split(':');
    let hour = parts.next()?.parse::<u32>().ok()?;
    let minute = parts.next()?.parse::<u32>().ok()?;
    (hour < 24 && minute < 60).then_some((hour, minute))
}

fn cron_expression(schedule: &SchedulerSchedule) -> Option<String> {
    match schedule.kind.as_str() {
        "daily" => {
            let (hour, minute) = parse_clock(schedule.time.as_deref())?;
            Some(format!("{minute} {hour} * * *"))
        }
        "weekly" => {
            let (hour, minute) = parse_clock(schedule.time.as_deref())?;
            if schedule.weekdays.is_empty() {
                return None;
            }
            let days = schedule
                .weekdays
                .iter()
                .filter(|day| **day <= 6)
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",");
            (!days.is_empty()).then(|| format!("{minute} {hour} * * {days}"))
        }
        "monthly" => {
            let (hour, minute) = parse_clock(schedule.time.as_deref())?;
            let day = schedule.day_of_month?.clamp(1, 31);
            Some(format!("{minute} {hour} {day} * *"))
        }
        "cron" => schedule.cron.as_ref().map(|value| value.trim().to_string()),
        _ => None,
    }
}

fn next_due(task: &SchedulerTask, from: DateTime<Local>) -> Option<DateTime<Local>> {
    match task.schedule.kind.as_str() {
        "interval" => {
            let seconds = task.schedule.interval_seconds?.max(60);
            Some(from + Duration::seconds(seconds as i64))
        }
        "daily" | "weekly" | "monthly" | "cron" => {
            let expression = cron_expression(&task.schedule)?;
            let schedule = Schedule::new(&expression).ok()?;
            schedule.upcoming(&(from + Duration::seconds(1)))
        }
        _ => None,
    }
}

fn emit_due(app: &AppHandle, task_id: &str, reason: &str, when: DateTime<Local>) {
    let _ = app.emit(
        SCHEDULER_EVENT,
        ScheduleDueEvent {
            task_id: task_id.to_string(),
            reason: reason.to_string(),
            scheduled_at: when.to_rfc3339(),
        },
    );
}

#[cfg(windows)]
fn on_battery_power() -> bool {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    unsafe { GetSystemPowerStatus(&mut status) != 0 && status.ACLineStatus == 0 }
}

#[cfg(not(windows))]
fn on_battery_power() -> bool {
    false
}

fn fire_startup_tasks(app: &AppHandle, state: &SchedulerState, inner: &mut SchedulerInner) {
    if inner.paused {
        return;
    }
    let now = Local::now();
    let tasks = inner.tasks.values().cloned().collect::<Vec<_>>();
    for task in tasks {
        if !task.enabled {
            continue;
        }
        if task.schedule.kind == "startup" && inner.startup_fired.insert(task.task_id.clone()) {
            if task.pause_on_battery && on_battery_power() {
                inner
                    .deferred_power
                    .insert(task.task_id.clone(), "startup".into());
            } else {
                emit_due(app, &task.task_id, "startup", now);
            }
        }
        if state.launched_from_login
            && task.schedule.kind == "login"
            && inner.login_fired.insert(task.task_id.clone())
        {
            if task.pause_on_battery && on_battery_power() {
                inner
                    .deferred_power
                    .insert(task.task_id.clone(), "login".into());
            } else {
                emit_due(app, &task.task_id, "login", now);
            }
        }
    }
}

pub fn load_and_start(app: &AppHandle, state: &SchedulerState) {
    if let Ok(path) = scheduler_path(app) {
        if let Ok(bytes) = fs::read(path) {
            if let Ok(saved) = serde_json::from_slice::<PersistedScheduler>(&bytes) {
                if let Ok(mut inner) = state.inner.lock() {
                    inner.paused = saved.paused;
                    inner.next_due = saved.next_due;
                    inner.tasks = saved
                        .tasks
                        .into_iter()
                        .map(|task| (task.task_id.clone(), task))
                        .collect();
                }
            }
        }
    }

    let app = app.clone();
    thread::spawn(move || {
        let mut previous_tick = Local::now();
        loop {
            thread::sleep(StdDuration::from_secs(TICK_SECONDS));
            let state = app.state::<SchedulerState>();
            let now = Local::now();
            let resumed =
                now.signed_duration_since(previous_tick).num_seconds() > (TICK_SECONDS as i64 * 3);
            previous_tick = now;

            let mut inner = match state.inner.lock() {
                Ok(inner) => inner,
                Err(_) => continue,
            };
            if inner.paused {
                continue;
            }

            let on_battery = on_battery_power();
            if !on_battery && !inner.deferred_power.is_empty() {
                let deferred = inner.deferred_power.drain().collect::<Vec<_>>();
                for (task_id, reason) in deferred {
                    if inner.tasks.get(&task_id).is_some_and(|task| task.enabled) {
                        emit_due(&app, &task_id, &reason, now);
                    }
                }
            }

            if resumed {
                let resume_tasks = inner.tasks.values().cloned().collect::<Vec<_>>();
                for task in resume_tasks {
                    if task.enabled && task.schedule.kind == "resume" {
                        if task.pause_on_battery && on_battery {
                            inner
                                .deferred_power
                                .insert(task.task_id.clone(), "resume".into());
                        } else {
                            emit_due(&app, &task.task_id, "resume", now);
                        }
                    }
                }
            }

            let task_ids = inner.tasks.keys().cloned().collect::<Vec<_>>();
            for task_id in task_ids {
                let Some(task) = inner.tasks.get(&task_id).cloned() else {
                    continue;
                };
                if !task.enabled {
                    continue;
                }
                let due_epoch = match inner.next_due.get(&task_id).copied() {
                    Some(value) => value,
                    None => {
                        if let Some(next) = next_due(&task, now) {
                            inner.next_due.insert(task_id.clone(), next.timestamp());
                        }
                        continue;
                    }
                };
                if now.timestamp() < due_epoch {
                    continue;
                }

                if task.pause_on_battery && on_battery {
                    continue;
                }

                let lateness = now.timestamp() - due_epoch;
                if task.run_missed || lateness <= MISSED_GRACE_SECONDS {
                    emit_due(&app, &task_id, "schedule", now);
                }
                if let Some(next) = next_due(&task, now) {
                    inner.next_due.insert(task_id.clone(), next.timestamp());
                } else {
                    inner.next_due.remove(&task_id);
                }
            }
            let _ = persist(&app, &inner);
        }
    });
}

pub fn sync_tasks(
    app: &AppHandle,
    state: &SchedulerState,
    tasks: Vec<SchedulerTask>,
) -> Result<SchedulerStatus, String> {
    let now = Local::now();
    let mut inner = state.inner.lock().map_err(|_| "调度状态锁异常。")?;
    let previous = inner.tasks.clone();
    let incoming = tasks
        .into_iter()
        .map(|task| (task.task_id.clone(), task))
        .collect::<HashMap<_, _>>();

    inner
        .next_due
        .retain(|task_id, _| incoming.contains_key(task_id));
    for (task_id, task) in &incoming {
        if previous.get(task_id) != Some(task) || !inner.next_due.contains_key(task_id) {
            if let Some(next) = next_due(task, now) {
                inner.next_due.insert(task_id.clone(), next.timestamp());
            } else {
                inner.next_due.remove(task_id);
            }
        }
    }
    inner.tasks = incoming;
    fire_startup_tasks(app, state, &mut inner);
    persist(app, &inner)?;
    Ok(status_from_inner(&inner))
}

fn status_from_inner(inner: &SchedulerInner) -> SchedulerStatus {
    let entries = inner
        .tasks
        .keys()
        .map(|task_id| SchedulerEntryStatus {
            task_id: task_id.clone(),
            next_run_at: inner.next_due.get(task_id).and_then(|timestamp| {
                DateTime::from_timestamp(*timestamp, 0)
                    .map(|value| value.with_timezone(&Local).to_rfc3339())
            }),
        })
        .collect();
    SchedulerStatus {
        paused: inner.paused,
        entries,
    }
}

pub fn status(state: &SchedulerState) -> Result<SchedulerStatus, String> {
    let inner = state.inner.lock().map_err(|_| "调度状态锁异常。")?;
    Ok(status_from_inner(&inner))
}

pub fn set_paused(app: &AppHandle, state: &SchedulerState, paused: bool) -> Result<(), String> {
    let mut inner = state.inner.lock().map_err(|_| "调度状态锁异常。")?;
    inner.paused = paused;
    persist(app, &inner)
}

#[cfg(test)]
mod tests {
    use super::{next_due, SchedulerSchedule, SchedulerTask};
    use chrono::{Duration, Local, TimeZone, Timelike};

    fn task(schedule: SchedulerSchedule) -> SchedulerTask {
        SchedulerTask {
            task_id: "test".into(),
            name: "Test".into(),
            enabled: true,
            run_missed: true,
            pause_on_battery: false,
            schedule,
        }
    }

    #[test]
    fn interval_has_minimum_one_minute_and_expected_next_due() {
        let from = Local.with_ymd_and_hms(2026, 9, 7, 10, 0, 0).unwrap();
        let next = next_due(
            &task(SchedulerSchedule {
                kind: "interval".into(),
                interval_seconds: Some(30),
                time: None,
                weekdays: vec![],
                day_of_month: None,
                cron: None,
            }),
            from,
        )
        .unwrap();
        assert_eq!(next, from + Duration::seconds(60));
    }

    #[test]
    fn cron_finds_next_matching_time() {
        let from = Local.with_ymd_and_hms(2026, 9, 7, 10, 14, 30).unwrap();
        let next = next_due(
            &task(SchedulerSchedule {
                kind: "cron".into(),
                interval_seconds: None,
                time: None,
                weekdays: vec![],
                day_of_month: None,
                cron: Some("15 10 * * *".into()),
            }),
            from,
        )
        .unwrap();
        assert_eq!(next.hour(), 10);
        assert_eq!(next.minute(), 15);
    }
}
