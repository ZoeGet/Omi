import json
from pathlib import Path
import re
import subprocess
import threading
import time


REFRESH_SECONDS = 5 * 60
MAX_CACHE_SECONDS = 2 * REFRESH_SECONDS
WEEK_MINUTES = 7 * 24 * 60


def weekly_window(result, now):
    buckets = result.get("rateLimitsByLimitId")
    bucket = buckets.get("codex") if isinstance(buckets, dict) and buckets else result.get("rateLimits")
    if not isinstance(bucket, dict) or bucket.get("limitId") not in (None, "codex"):
        return None
    windows = [bucket.get(key) for key in ("primary", "secondary")]
    weekly = [item for item in windows if isinstance(item, dict) and item.get("windowDurationMins") == WEEK_MINUTES]
    if len(weekly) != 1:
        return None
    used, reset = weekly[0].get("usedPercent"), weekly[0].get("resetsAt")
    if type(used) is not int or not 0 <= used <= 100:
        return None
    if reset is not None and (type(reset) is not int or not now < reset <= now + WEEK_MINUTES * 60):
        return None
    return dict(remaining=100 - used, resetsAt=reset)


def monitored_image():
    from monitor_setup import MonitorSetup, codex_images
    receipt = MonitorSetup().owned()
    if not receipt:
        return None
    selected = {Path(p).resolve() for p in receipt["images"]}
    #  只允许已选程序或同一安装目录内唯一运行的新版本 / Only use a selected executable or the sole running update in the same installation
    def version_dir(path):
        return path.parent.parent.name.lower() == "bin" and re.fullmatch(r"[0-9a-fA-F]{16}", path.parent.name)

    roots = {p.parent.parent for p in selected if version_dir(p)}
    candidates = {Path(p).resolve() for p in codex_images()}
    matches = [p for p in candidates if p.name.lower() == "codex.exe" and p.is_file() and
               (p in selected or (version_dir(p) and p.parent.parent in roots))]
    return matches[0] if len(matches) == 1 else None


def query_weekly():
    try:
        image = monitored_image()
    except (OSError, subprocess.SubprocessError):
        return None
    if not image:
        return None
    #  使用独立标准输入输出通道，不打开网络监听或读取登录文件 / Use private stdio without opening a listener or reading credential files
    with subprocess.Popen([str(image), "app-server", "--listen", "stdio://"], cwd=image.parent,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          text=True, encoding="utf-8", creationflags=subprocess.CREATE_NO_WINDOW) as process:
        def send(message):
            process.stdin.write(json.dumps(message) + "\n")
            process.stdin.flush()

        def reply(request_id):
            for line in process.stdout:
                message = json.loads(line)
                if message.get("id") == request_id and "method" not in message:
                    error = message.get("error")
                    if isinstance(error, dict) and error.get("code") == -32603:
                        detail = str(error.get("message", "")).lower()
                        if any(reason in detail for reason in ("timeout", "timed out", "connection reset",
                                                               "temporarily unavailable")):
                            raise ConnectionError("quota service unavailable")
                    return message.get("result")
            raise ConnectionError("quota channel closed")

        timeout = threading.Timer(20, process.kill)
        timeout.start()
        try:
            send(dict(id=1, method="initialize", params=dict(clientInfo=dict(name="omi_desktop", version="1.0"))))
            if not isinstance(reply(1), dict):
                return None
            send(dict(method="initialized", params={}))
            send(dict(id=2, method="account/rateLimits/read"))
            result = reply(2)
            return weekly_window(result, time.time()) if isinstance(result, dict) else None
        finally:
            timeout.cancel()
            process.stdin.close()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                process.kill()


class WeeklyQuota:
    def __init__(self, query=query_weekly):
        self.query = query
        self.lock = threading.Lock()
        self.value = None
        self.refresh_at = 0
        self.expires_at = None
        self.busy = False

    def _refresh(self):
        transient = False
        try:
            value = self.query()
        except (OSError, subprocess.SubprocessError):
            transient = True
            value = None
        except (ValueError, TypeError, KeyError, AttributeError):
            value = None
        with self.lock:
            now = time.monotonic()
            self.refresh_at = now + REFRESH_SECONDS
            if transient and self.value is not None and self.expires_at is not None:
                self.refresh_at = min(self.refresh_at, self.expires_at)
            else:
                self.value = value
                self.expires_at = now + MAX_CACHE_SECONDS if value is not None else None
            self.busy = False

    def current(self):
        #  心跳线程只读缓存，不等待 Codex 或网络 / The heartbeat loop never waits for Codex or the network
        with self.lock:
            now = time.monotonic()
            reset = self.value and self.value.get("resetsAt")
            if (reset is not None and time.time() >= reset) or (self.expires_at is not None and now >= self.expires_at):
                self.value = None
                self.expires_at = None
                self.refresh_at = now
            if not self.busy and now >= self.refresh_at:
                self.busy = True
                threading.Thread(target=self._refresh, daemon=True, name="Omi weekly quota").start()
            return self.value
