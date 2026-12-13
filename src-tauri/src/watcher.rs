use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

/// 判断文件变更事件是否与 Antigravity 用量日志或元数据相关
pub fn is_relevant_path(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    matches!(
        name,
        "transcript.jsonl"
            | "conversation_summaries.db"
            | "conversation_summaries.db-wal"
            | "conversation_summaries.db-shm"
    )
}

/// 判断文件变更事件是否与 Qoder 用量日志（*.jsonl）相关
pub fn is_qoder_relevant_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("jsonl"))
        .unwrap_or(false)
}

/// 带防抖合并的本地文件系统监听器
///
/// 仅以只读方式订阅目录变更事件；在防抖时间窗口内合并多次连续写入，
/// 避免模型流式写盘时反复触发扫描。
pub struct DebouncedWatcher {
    stop_flag: Arc<AtomicBool>,
    _watcher: RecommendedWatcher,
    worker: Option<JoinHandle<()>>,
}

impl DebouncedWatcher {
    /// 启动对指定目录的递归监听（默认匹配 Antigravity 日志与元数据）
    pub fn start<F>(watch_dir: PathBuf, debounce: Duration, on_trigger: F) -> Result<Self, String>
    where
        F: Fn() + Send + Sync + 'static,
    {
        Self::start_with_filter(watch_dir, debounce, is_relevant_path, on_trigger)
    }

    /// 启动带自定义路径过滤器的递归目录监听（供 Antigravity 与 Qoder 共用）
    pub fn start_with_filter<P, F>(
        watch_dir: PathBuf,
        debounce: Duration,
        path_filter: P,
        on_trigger: F,
    ) -> Result<Self, String>
    where
        P: Fn(&Path) -> bool + Send + Sync + 'static,
        F: Fn() + Send + Sync + 'static,
    {
        if !watch_dir.exists() {
            return Err(format!("监听目录不存在: {}", watch_dir.display()));
        }

        let (tx, rx) = mpsc::channel::<()>();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_for_cb = Arc::clone(&stop_flag);

        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if stop_for_cb.load(Ordering::Relaxed) {
                return;
            }
            let Ok(event) = res else {
                return;
            };
            // 仅响应内容写入、创建、删除、重命名事件，忽略纯访问事件
            let kind_match = matches!(
                event.kind,
                EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_)
            );
            if !kind_match {
                return;
            }
            if event.paths.iter().any(|p| path_filter(p)) {
                let _ = tx.send(());
            }
        })
        .map_err(|e| format!("初始化文件监听器失败: {e}"))?;

        watcher
            .watch(&watch_dir, RecursiveMode::Recursive)
            .map_err(|e| format!("监听目录失败 ({}): {e}", watch_dir.display()))?;

        let stop_for_thread = Arc::clone(&stop_flag);
        let callback = Arc::new(on_trigger);

        let worker = thread::spawn(move || {
            let mut pending_since: Option<Instant> = None;
            let poll_interval = Duration::from_millis(50);

            while !stop_for_thread.load(Ordering::Relaxed) {
                match rx.recv_timeout(poll_interval) {
                    Ok(()) => {
                        // 收到事件后重置防抖计时，并尽可能排空当前队列中积压的事件
                        pending_since = Some(Instant::now());
                        while rx.try_recv().is_ok() {
                            pending_since = Some(Instant::now());
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        if let Some(last) = pending_since {
                            if last.elapsed() >= debounce {
                                pending_since = None;
                                if !stop_for_thread.load(Ordering::Relaxed) {
                                    callback();
                                }
                            }
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
        });

        Ok(Self {
            stop_flag,
            _watcher: watcher,
            worker: Some(worker),
        })
    }

    /// 显式停止监听线程
    pub fn stop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for DebouncedWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}
