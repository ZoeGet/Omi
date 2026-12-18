import threading


PAIRING_FIELDS = {
    "pair": {"address", "code"},
    "re-pair": {"address", "code"},
    "inspect-wireless": {"address"},
    "verify-wireless": {"address"},
    "find-wireless": {"address"},
    "relocate-wireless": {"address", "previous"},
}


def failure_message(action):
    #  不回传对端原文、异常或六位码 / Never forward peer text, exceptions or pairing codes
    if action == "re-pair":
        return "配对还没确认。请保留原记录，先点「验证连接」。需要新码时，等 Omi 联网后长按 Function 约 3 秒。"
    if action == "inspect-wireless":
        return "无法检测设备配对状态：请确认 IP、局域网互通及设备在线，并退出其他电脑的 Omi。检测失败不代表设备未绑定。"
    if action in ("find-wireless", "relocate-wireless"):
        return "未能在当前网络验证原设备。原配对记录已保留；请确认设备在线、没有其他电脑占用连接、网络未开启客户端隔离，再重试或手动更新地址。"
    return "无线验证未完成：已配对设备换网后，请点击重新查找；首次配对请核对地址和六位码。"


class PairingTask:
    def __init__(self, events):
        self.events = events
        self.stop = threading.Event()
        self.worker = None
        self.socket = None

    @property
    def active(self):
        return self.worker is not None and self.worker.is_alive()

    def start(self, action, body):
        if (self.active or not isinstance(body, dict) or set(body) != PAIRING_FIELDS[action]
                or any(not isinstance(value, str) or "\0" in value for value in body.values())):
            raise ValueError("invalid-pairing-request")
        from wireless_pairing import endpoint
        address = endpoint(body["address"])
        previous = endpoint(body["previous"]) if "previous" in body else None
        code = body.get("code", "")
        if "code" in body and (len(code) != 6 or not code.isascii() or not code.isdecimal()):
            raise ValueError("配对码必须为六位数字")
        self.stop.clear()
        self.worker = threading.Thread(target=self._run, args=(action, address, previous, code), name="omi-pairing")
        self.worker.start()

    def close(self):
        self.stop.set()
        wire = self.socket
        if wire:
            wire.close()
        if self.worker:
            self.worker.join()
            self.worker = None

    def _connect(self, address, pin=None):
        from wireless_pairing import PairingSocket
        wire = PairingSocket(address, pin)
        self.socket = wire
        if self.stop.is_set():
            wire.close()
            raise ConnectionError("cancelled")
        return wire

    def _execute(self, action, address, previous, code):
        from wireless_pairing import inspect_pairing, pair_device, relocate_device, verify_device
        if action == "inspect-wireless":
            return dict(port=address, pairingState=inspect_pairing(address, socket_factory=self._connect))
        if action == "find-wireless":
            from wireless_discovery import find_device
            return dict(port=find_device(address, stop=self.stop, socket_factory=self._connect))
        if action == "relocate-wireless":
            return dict(port=relocate_device(previous, address, socket_factory=self._connect, stop=self.stop))
        if action == "verify-wireless":
            verify_device(address, socket_factory=self._connect)
        elif action == "pair":
            pair_device(address, code, socket_factory=self._connect)
        elif action == "re-pair":
            pair_device(address, code, socket_factory=self._connect, replace=True)
        else:
            raise ValueError("invalid-pairing-request")
        return dict(port=address)

    def _run(self, action, address, previous, code):
        from wireless_pairing import RepairRequired
        try:
            result = dict(ok=True, **self._execute(action, address, previous, code))
        except RepairRequired:
            result = dict(ok=False, port=address, pairingState="repair-required",
                          error="设备已有绑定，本机没有对应凭据。请点击重新配对，并使用屏幕上的新码确认。")
        except Exception:
            result = dict(ok=False, port=address, error=failure_message(action))
        finally:
            self.socket = None
        self.events.put(dict(kind="pairing", command=action, **result))
