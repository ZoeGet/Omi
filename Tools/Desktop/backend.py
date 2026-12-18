import argparse
import json
from pathlib import Path
import sys
import threading

sys.path.insert(0, str(Path(__file__).resolve().parent))
from controller import MAX_JSON_BYTES, default_monitor_root, validate_light, validate_monitor_profile
from pairing_task import PAIRING_FIELDS, PairingTask
from worker import DEVICE_COMMANDS, DeviceWorker


CONNECT = {"connect", "connect-wireless"}
SETUP = {"monitor-setup-status", "monitor-setup-install", "monitor-setup-uninstall"}
WITH_BODY = CONNECT | PAIRING_FIELDS.keys() | {"light", "monitor-profile", "forget-wireless", "monitor-setup-install"}


class EventBuffer:
    def __init__(self):
        self.lock = threading.Lock()
        self.pending = {}

    def put(self, event):
        #  保留各类最新事件及其顺序，后台窗口暂停时不积压状态 / Keep each latest event in order without accumulating status while the window is suspended
        with self.lock:
            self.pending.pop(event["kind"], None)
            self.pending[event["kind"]] = event

    def drain(self):
        with self.lock:
            events = list(self.pending.values())
            self.pending.clear()
        return events


class Backend:
    def __init__(self, *, demo=False):
        self.demo = demo
        self.events = EventBuffer()
        self.worker = None
        self.pairing = PairingTask(self.events)
        self.connected = self.busy = False
        self.monitor_watcher = None

    def watch_monitor(self):
        try:
            from monitor_setup import MonitorSetup
            setup = MonitorSetup()
            result = setup.auto_update()
        except Exception:
            result = dict(state="manual-update", message="自动检查 Codex 监控失败，请到设置重新检测并修复监控。")
        if result:
            self.events.put(dict(kind="monitor-setup", update=result))

    def ports(self):
        if self.demo:
            return [dict(device="demo", description="演示设备")]
        from serial.tools import list_ports
        return [dict(device=item.device, description=item.description) for item in list_ports.comports()]

    def drain(self):
        events = self.events.drain()
        for event in events:
            if event["kind"] == "connected":
                self.connected, self.busy = True, False
            elif event["kind"] == "reconnecting":
                self.connected, self.busy = False, True
            elif event["kind"] == "disconnected":
                self.connected = self.busy = False
            elif event["kind"] in ("command", "pairing"):
                self.busy = False
        return events

    def close(self):
        self.pairing.close()
        if self.worker:
            self.worker.stop()
            #  等待原工作线程完成既有释放流程，不增加另一套超时 / Wait for the existing worker release flow without introducing another timeout
            self.worker.join()
            self.worker = None
        if self.monitor_watcher:
            self.monitor_watcher.join()
            self.monitor_watcher = None

    @property
    def in_use(self):
        return self.connected or self.busy or self.pairing.active or bool(self.worker and self.worker.is_alive())

    def configure_monitor(self, action, body):
        from monitor_setup import MonitorSetup
        setup = MonitorSetup()
        if action == "monitor-setup-status":
            status = setup.status()
            if status["state"] == "ready":
                self.events.put(dict(kind="monitor-setup", update=None))
            return status
        if self.demo or self.in_use:
            raise ValueError("请断开设备后配置监控；演示模式不修改 Codex 配置。")
        if action == "monitor-setup-install":
            if not isinstance(body, dict) or set(body) != {"images"}:
                raise ValueError("invalid-monitor-setup-request")
            return setup.install(body["images"])
        return setup.uninstall()

    def forget_device(self, body):
        if self.demo or self.in_use:
            raise ValueError("请先断开连接并等待当前操作完成。")
        if not isinstance(body, dict) or set(body) != {"address", "version", "confirmed"} or body["confirmed"] is not True:
            raise ValueError("请确认要从本机移除的设备。")
        from wireless_pairing import PairingStore
        PairingStore().forget(body["address"], body["version"])

    def connect(self, action, body):
        if self.in_use:
            raise ValueError("connection-already-open")
        if (not isinstance(body, dict) or set(body) != {"port", "root", "bindings"}
                or any(not isinstance(value, str) or not value or "\0" in value for value in body.values())):
            raise ValueError("invalid-connection-settings")
        wireless = action == "connect-wireless"
        if wireless:
            from wireless_pairing import PairingStore, endpoint
            if self.demo or not PairingStore().load(endpoint(body["port"])):
                raise ValueError("wireless-pairing-required")
        elif body["port"] not in {port["device"] for port in self.ports()}:
            raise ValueError("port-not-found")
        self.worker = DeviceWorker(self.events, port=body["port"], root=Path(body["root"]),
                                   bindings=Path(body["bindings"]), demo=self.demo, wireless=wireless)
        self.busy = True
        self.worker.start()

    def submit(self, action, body):
        if not self.connected or self.busy or not self.worker or not self.worker.is_alive():
            raise ValueError("device-not-ready")
        if action == "light":
            validate_light(body)
        if action == "monitor-profile":
            validate_monitor_profile(body)
        self.worker.submit(action, body)
        self.busy = True

    def dispatch(self, action, body):
        if action == "init":
            root = default_monitor_root()
            if not self.demo and self.monitor_watcher is None:
                self.monitor_watcher = threading.Thread(target=self.watch_monitor, name="omi-monitor-update")
                self.monitor_watcher.start()
            return dict(demo=self.demo, root=str(root), bindings=str(root / "host-bindings.json"), ports=self.ports())
        if action == "ports":
            return self.ports()
        if action in SETUP:
            return self.configure_monitor(action, body)
        if action == "poll":
            return None
        if action == "paired-devices":
            from wireless_pairing import PairingStore
            return [] if self.demo else PairingStore().devices()
        if action == "forget-wireless":
            return self.forget_device(body)
        if action in PAIRING_FIELDS:
            if self.demo or self.in_use:
                raise ValueError("invalid-pairing-request")
            self.pairing.start(action, body)
            self.busy = True
            return None
        if action in CONNECT:
            return self.connect(action, body)
        if action in DEVICE_COMMANDS:
            return self.submit(action, body)
        if action == "disconnect":
            if not self.worker or not self.worker.is_alive():
                raise ValueError("device-not-ready")
            self.busy = True
            self.worker.stop()
            return None
        if action == "close":
            return self.close()
        raise ValueError("unknown-command")

    def call(self, message):
        events = self.drain()
        try:
            if (not isinstance(message, dict) or set(message) != {"action", "body"}
                    or not isinstance(message["action"], str)):
                raise ValueError("invalid-request")
            action, body = message["action"], message["body"]
            if action not in WITH_BODY and body is not None:
                raise ValueError("unexpected-body")
            result = dict(ok=True, result=self.dispatch(action, body))
        except Exception as error:
            result = dict(ok=False, error=str(error))
        return dict(result, events=events + self.drain())


def main():
    parser = argparse.ArgumentParser(description="OmiPet device worker over local stdio")
    parser.add_argument("--demo", action="store_true")
    backend = Backend(demo=parser.parse_args().demo)
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        while line := sys.stdin.buffer.readline(MAX_JSON_BYTES + 2):
            try:
                if len(line) > MAX_JSON_BYTES + 1 or not line.endswith(b"\n"):
                    while line and not line.endswith(b"\n"):
                        line = sys.stdin.buffer.readline(MAX_JSON_BYTES + 2)
                    raise ValueError("request-too-large-or-incomplete")
                message = json.loads(line)
                reply = backend.call(message)
            except (ValueError, UnicodeError, RecursionError):
                message = None
                reply = dict(ok=False, error="invalid-json-request", events=backend.drain())
            print(json.dumps(reply, ensure_ascii=False, allow_nan=False), flush=True)
            if reply["ok"] and message["action"] == "close":
                break
    finally:
        #  宿主异常退出导致管道 EOF 时也释放设备 / Release the device when host termination closes the pipe
        backend.close()


if __name__ == "__main__":
    if sys.argv[1:] == ["--collect-hook"]:
        from hook_runner import main as collect_hook
        sys.exit(collect_hook())
    else:
        main()
