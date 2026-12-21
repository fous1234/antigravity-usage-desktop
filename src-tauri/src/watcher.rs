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

/// 内部防抖工作线程唤醒信号
enum WatchSignal {
    Event,
    Stop,
}

/// 带防抖合并的本地文件系统监听器
///
/// 仅以只读方式订阅目录变更事件；在防抖时间窗口内合并多次连续写入，
/// 空闲时完全阻塞挂起，避免无效轮询唤醒 CPU。
pub struct DebouncedWatcher {
    stop_flag: Arc<AtomicBool>,
    signal_tx: mpsc::Sender<WatchSignal>,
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

        let (tx, rx) = mpsc::channel::<WatchSignal>();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_for_cb = Arc::clone(&stop_flag);
        let cb_tx = tx.clone();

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
                let _ = cb_tx.send(WatchSignal::Event);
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

            while !stop_for_thread.load(Ordering::Relaxed) {
                let incoming = match pending_since {
                    None => {
                        // 空闲期阻塞挂起，零 CPU 轮询唤醒
                        match rx.recv() {
                            Ok(sig) => Some(sig),
                            Err(_) => break,
                        }
                    }
                    Some(last) => {
                        let remaining = debounce.saturating_sub(last.elapsed());
                        if remaining.is_zero() {
                            pending_since = None;
                            if !stop_for_thread.load(Ordering::Relaxed) {
                                callback();
                            }
                            continue;
                        }
                        match rx.recv_timeout(remaining) {
                            Ok(sig) => Some(sig),
                            Err(mpsc::RecvTimeoutError::Timeout) => {
                                pending_since = None;
                                if !stop_for_thread.load(Ordering::Relaxed) {
                                    callback();
                                }
                                None
                            }
                            Err(mpsc::RecvTimeoutError::Disconnected) => break,
                        }
                    }
                };

                if let Some(sig) = incoming {
                    if matches!(sig, WatchSignal::Stop) {
                        break;
                    }
                    // 收到事件后重置防抖计时，并排空积压队列
                    pending_since = Some(Instant::now());
                    let mut should_stop = false;
                    while let Ok(next_sig) = rx.try_recv() {
                        if matches!(next_sig, WatchSignal::Stop) {
                            should_stop = true;
                            break;
                        }
                        pending_since = Some(Instant::now());
                    }
                    if should_stop {
                        break;
                    }
                }
            }
        });

        Ok(Self {
            stop_flag,
            signal_tx: tx,
            _watcher: watcher,
            worker: Some(worker),
        })
    }

    /// 显式停止监听线程（立即唤醒阻塞中的工作线程）
    pub fn stop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        let _ = self.signal_tx.send(WatchSignal::Stop);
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn stop_from_idle_blocking_state_exits_promptly() {
        let dir = tempfile::tempdir().expect("创建临时目录失败");
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_clone = Arc::clone(&calls);

        let mut watcher = DebouncedWatcher::start(
            dir.path().to_path_buf(),
            Duration::from_secs(10),
            move || {
                calls_clone.fetch_add(1, Ordering::SeqCst);
            },
        )
        .expect("启动监听器失败");

        // 等待线程进入阻塞 recv() 空闲态
        thread::sleep(Duration::from_millis(50));

        let started = Instant::now();
        watcher.stop();
        assert!(
            started.elapsed() < Duration::from_millis(500),
            "空闲阻塞态下停止监听器耗时过长: {:?}",
            started.elapsed()
        );
        assert_eq!(calls.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn rapid_writes_debounce_into_single_callback() {
        let dir = tempfile::tempdir().expect("创建临时目录失败");
        let target = dir.path().join("transcript.jsonl");
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_clone = Arc::clone(&calls);

        let _watcher = DebouncedWatcher::start(
            dir.path().to_path_buf(),
            Duration::from_millis(120),
            move || {
                calls_clone.fetch_add(1, Ordering::SeqCst);
            },
        )
        .expect("启动监听器失败");

        for i in 0..5 {
            fs::write(&target, format!("{{\"seq\":{i}}}\n")).expect("写入测试日志失败");
            thread::sleep(Duration::from_millis(20));
        }

        // 等待防抖窗口到期并触发
        let deadline = Instant::now() + Duration::from_secs(2);
        while calls.load(Ordering::SeqCst) == 0 && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(30));
        }

        // 再静默观察 200ms 确认不会重复触发
        thread::sleep(Duration::from_millis(200));
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }
}
