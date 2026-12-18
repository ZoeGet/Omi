import copy
import re
import time

from protocol import (Limits, MAX_SEQUENCE, OPERATIONS, ProtocolError, decode, encode, envelope,
                      token, validate_light, validate_light_output, validate_monitor_profile)


class HostSession:
    def __init__(self, welcome, limits):
        welcome = decode(encode(welcome, limits), limits)
        if welcome["type"] != "welcome" or welcome["seq"] != 0 or welcome["session"]:
            raise ProtocolError("welcome-required")
        body = welcome["body"]
        if (type(body.get("maxJsonBytes")) is not int or type(body.get("maxSessions")) is not int
                or type(body.get("leaseMs")) is not int or body["leaseMs"] <= 0
                or not isinstance(body.get("operations"), list) or "hello" not in body["operations"]):
            raise ProtocolError("invalid-capabilities")
        self.limits = Limits(min(limits.max_json_bytes, body["maxJsonBytes"]),
                             min(limits.max_sessions, body["maxSessions"]))
        self.operations = body["operations"]
        #  每次握手独立识别固件，未知版本沿用设备回读 / Identify each connection independently and fall back to readback for unknown builds
        firmware = body.get("firmware")
        self.firmware = firmware if firmware in ("omi", "omi-debug") else None
        version = body.get("firmwareVersion")
        self.firmware_version = (version if self.firmware and isinstance(version, str)
                                 and re.fullmatch(r"[0-9][0-9A-Za-z.+_-]{0,30}", version) else None)
        self.brightness_limit = body.get("brightnessLimit")
        if "brightnessLimit" in body and (type(self.brightness_limit) is not int or not 0 <= self.brightness_limit <= 255):
            raise ProtocolError("invalid-capabilities")
        self.local_preset = None
        if "localPreset" in body:
            validate_light(body["localPreset"])
            self.local_preset = copy.deepcopy(body["localPreset"])
        self.light_output_supported = body.get("lightOutput", False)
        if type(self.light_output_supported) is not bool or (self.light_output_supported and
                (self.brightness_limit is None or "heartbeat" not in self.operations)):
            raise ProtocolError("invalid-capabilities")
        self.light_output = None
        self.light_output_at = None
        if 'taskCards' in body and type(body['taskCards']) is not bool:
            raise ProtocolError('invalid-capabilities')
        self.task_cards = body.get('taskCards', False)
        self.solo_title = body.get('soloTitle', False)
        if type(self.solo_title) is not bool or (self.solo_title and not self.task_cards):
            raise ProtocolError('invalid-capabilities')
        self.weekly_quota = body.get("weeklyQuota", False)
        if type(self.weekly_quota) is not bool:
            raise ProtocolError("invalid-capabilities")
        if "freshnessChallenge" in body and type(body["freshnessChallenge"]) is not bool:
            raise ProtocolError("invalid-capabilities")
        self.freshness_challenge = body.get("freshnessChallenge", False)
        if "monitorLights" in body and type(body["monitorLights"]) is not bool:
            raise ProtocolError("invalid-capabilities")
        self.monitor_lights = body.get("monitorLights", False)
        if "monitorGreenOff" in body and type(body["monitorGreenOff"]) is not bool:
            raise ProtocolError("invalid-capabilities")
        self.monitor_green_off = body.get("monitorGreenOff", False)
        self.monitor_profile = None
        self.lease_ms = body["leaseMs"]
        self.boot, self.channel, self.session = welcome["boot"], welcome["channel"], token()
        self.next_seq = 1
        self.pending = None
        self.ready = False
        self.invalidated = False

    def prepare(self, kind, body):
        if self.invalidated:
            raise ProtocolError("reconnect-required")
        if self.pending is not None:
            raise ProtocolError("ack-pending")
        if kind not in self.operations or kind not in OPERATIONS or (not self.ready and kind != "hello"):
            raise ProtocolError("command-not-negotiated")
        if self.ready and kind == "hello":
            raise ProtocolError("already-initialized")
        if self.next_seq > MAX_SEQUENCE:
            raise ProtocolError("reconnect-required")
        message = envelope(self.boot, self.channel, self.session, self.next_seq, kind, body)
        try:
            self.pending = encode(message, self.limits)
        except ProtocolError as error:
            if kind != "snapshot" or "weeklyRemaining" not in body or str(error) != "message-too-large":
                raise
            #  帧空间不足时优先保留任务和时效校验 / Preserve task data and freshness checks when the frame is full
            message["body"] = {key: value for key, value in body.items() if key != "weeklyRemaining"}
            self.pending = encode(message, self.limits)
        if kind in ("heartbeat", "light", "release") or (kind == "monitorProfile" and body):
            self.light_output = self.light_output_at = None
        return decode(self.pending, self.limits)

    def retry(self):
        if self.pending is None:
            raise ProtocolError("no-pending-command")
        return decode(self.pending, self.limits)

    def accept(self, reply):
        reply = decode(encode(reply, self.limits), self.limits)
        if self.pending is None:
            raise ProtocolError("unexpected-ack")
        request = decode(self.pending, self.limits)
        if reply["type"] != "ack" or any(reply[key] != request[key] for key in ("boot", "channel", "session", "seq")):
            raise ProtocolError("ack-identity-mismatch")
        if (reply["body"].get("command") != request["type"] or type(reply["body"].get("ok")) is not bool):
            raise ProtocolError("invalid-ack")
        state = reply["body"].get("state")
        state_fields = {"mode", "displayStatus", "sourceLiveness", "leaseActive"}
        if self.monitor_green_off:
            state_fields.add("monitorOutput")
        if (not isinstance(state, dict) or set(state) != state_fields
                or (self.monitor_green_off and state.get("monitorOutput") not in ("local", "connected", "disconnected"))
                or state["mode"] not in ("local", "monitor") or type(state["leaseActive"]) is not bool
                or state["displayStatus"] not in ("working", "waitingApproval", "idle", "offline", "unknown")
                or state["sourceLiveness"] != "unverified"
                or (state["mode"] == "local" and state["displayStatus"] != "unknown")):
            raise ProtocolError("invalid-ack-state")
        if request["type"] == "hello" and not reply["body"]["ok"]:
            raise ProtocolError("hello-rejected-reconnect-required")
        readback = self.light_output_supported and request["type"] == "heartbeat" and reply["body"]["ok"]
        if readback:
            if "lightOutput" not in reply["body"]:
                raise ProtocolError("missing-light-output")
            validate_light_output(reply["body"]["lightOutput"], self.brightness_limit)
            if "localPreset" in reply["body"]:
                validate_light(reply["body"]["localPreset"])
        if "monitorProfile" in self.operations:
            validate_monitor_profile(reply["body"].get("monitorProfile"))
            self.monitor_profile = copy.deepcopy(reply["body"]["monitorProfile"])
        elif "monitorProfile" in reply["body"]:
            raise ProtocolError("unnegotiated-monitor-profile")
        if readback:
            if "localPreset" in reply["body"]:
                self.local_preset = copy.deepcopy(reply["body"]["localPreset"])
            self.light_output = copy.deepcopy(reply["body"]["lightOutput"])
            self.light_output_at = int(time.time() * 1000) if self.light_output else None
        elif not reply["body"]["ok"]:
            self.light_output = self.light_output_at = None
        self.pending = None
        self.next_seq += 1
        if request["type"] == "hello":
            self.ready = True
        if reply["body"].get("code") in ("connection-expired-reconnect-required", "sequence-conflict",
                                         "sequence-gap-or-stale", "wrong-session", "hello-required"):
            self.invalidated = True
            self.ready = False
        return reply["body"]
