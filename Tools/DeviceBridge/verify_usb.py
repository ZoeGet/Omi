import argparse
from contextlib import nullcontext
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import time

from protocol import Limits, serial_frame
from bridge import Health, positive_seconds
from usb_client import UsbClient


def probe_parser(description, *, log=True):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--port", required=True)
    parser.add_argument("--timeout-seconds", type=positive_seconds, required=True)
    parser.add_argument("--retries", type=int, required=True)
    parser.add_argument("--max-json-bytes", type=int, required=True)
    parser.add_argument("--max-sessions", type=int, required=True)
    parser.add_argument("--report", type=Path, required=True)
    if log:
        parser.add_argument("--log", type=Path, required=True)
    else:
        parser.set_defaults(log=None)
    return parser


def serial_stream(args):
    import serial
    stream = serial.Serial()
    stream.port, stream.baudrate = args.port, 115200
    stream.dtr = stream.rts = False
    stream.timeout = min(args.timeout_seconds, 0.1)
    stream.write_timeout = args.timeout_seconds
    return stream


def snapshot(revision, validity_ms, challenge=None, *, status="working"):
    session = dict(id="s1", observed=status, display=status, host="running")
    body = dict(revision=revision, validForMs=validity_ms, sourceLiveness="unverified",
                overallStatus=status, sessions=[session])
    if challenge is not None:
        body["challengeSeq"] = challenge
        if status == "unknown":
            session.update(observed="working", host="unverified")
    return body


def run_probe(parser, probe):
    parser.add_argument("--observation-budget-ms", type=int, required=True)
    args = parser.parse_args()
    if args.observation_budget_ms <= 0:
        parser.error("Observation budget must be positive")
    stream = serial_stream(args)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    if args.log:
        args.log.parent.mkdir(parents=True, exist_ok=True)
    report = dict(startedAtUtc=datetime.now(timezone.utc).isoformat(), port=args.port,
                  syntheticStatesOnly=True, physicalLedControl=False)
    with args.log.open("xb") if args.log else nullcontext() as trace:
        health = Health(4096)

        def record(data):
            trace.write(data)
            trace.flush()
            health.feed(data)

        client = UsbClient(stream, Limits(args.max_json_bytes, args.max_sessions),
                           timeout_seconds=args.timeout_seconds, retries=args.retries,
                           on_bytes=record if trace else None)
        try:
            stream.open()
            report.update(probe(client, args, health.report))
            if trace:
                report["health"] = health.report
                if not health.healthy:
                    report["result"] = "incomplete"
            report.setdefault("result", "pass")
        except Exception as error:
            report.update(result="fail", errorType=type(error).__name__)
            raise
        finally:
            if client.host is not None and client.host.monitor_lights:
                report["physicalLedControl"] = True
                report["visualVerified"] = False
            if client.host is not None and not report.get("releaseConfirmed"):
                try:
                    if client.host.pending is not None or client.host.invalidated:
                        client.connect()
                    client.release()
                except Exception:
                    pass
            if stream.is_open:
                stream.close()
            report["finishedAtUtc"] = datetime.now(timezone.utc).isoformat()
            output = json.dumps(report, ensure_ascii=False, indent=2)
            args.report.write_text(output + "\n", encoding="utf-8")
    print(output)
    return 0 if report["result"] == "pass" else 1


def main():
    parser = probe_parser("Verify USB on firmware without a freshness challenge. Snapshots can light the LEDs.")
    parser.add_argument("--observe-seconds", type=float, required=True)
    args = parser.parse_args()
    stream = serial_stream(args)
    checks = []
    report = dict(startedAtUtc=datetime.now(timezone.utc).isoformat(), port=args.port,
                  syntheticStatesOnly=True, physicalLedControl=False, checks=checks)
    args.log.parent.mkdir(parents=True, exist_ok=True)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    trace = args.log.open("xb")
    client = UsbClient(stream, Limits(args.max_json_bytes, args.max_sessions),
                       timeout_seconds=args.timeout_seconds, retries=args.retries,
                       on_bytes=lambda data: (trace.write(data), trace.flush()))

    def check(name, passed):
        checks.append(dict(name=name, passed=bool(passed)))
        if not passed:
            raise AssertionError(name)
        print("PASS " + name, flush=True)

    try:
        stream.open()
        welcome = client.connect()
        report["capabilities"] = welcome["body"]
        if client.host.monitor_lights:
            report.update(physicalLedControl=True, visualVerified=False)
        check("handshake", client.host.ready)
        pending = client.host.prepare("heartbeat", {})
        client._write(b"\n" + serial_frame(pending, client.host.limits))
        first = client._receive(client.clock() + args.timeout_seconds, lambda item:
                                item["type"] == "ack" and all(item[key] == pending[key]
                                for key in ("boot", "channel", "session", "seq")))
        check("first_ack_observed_before_intentional_drop", first["body"]["ok"])
        repeated = client.retry_pending()
        check("same_request_retry_is_duplicate", repeated["ok"] and repeated["duplicate"])
        reply = client.request("snapshot", snapshot(1, 1000))
        check("synthetic_snapshot", reply["ok"] and reply["state"]["displayStatus"] == "working")
        client.observe(1.2)
        reply = client.request("heartbeat", {})
        check("heartbeat_does_not_renew_snapshot", reply["ok"] and reply["state"]["displayStatus"] == "unknown")
        reply = client.release()
        check("release", reply["ok"] and reply["state"]["mode"] == "local" and not reply["state"]["leaseActive"])
        reply = client.request("heartbeat", {})
        check("heartbeat_after_release_stays_local", reply["state"]["mode"] == "local")
        client.request("snapshot", snapshot(2, 0, status="unknown"))
        stream.close()
        time.sleep(welcome["body"]["leaseMs"] / 1000 + 0.2)
        stream.open()
        reply = client.request("heartbeat", {})
        check("port_close_lease_expiry", not reply["ok"] and reply["code"] == "connection-expired-reconnect-required"
              and reply["state"]["mode"] == "local" and not reply["state"]["leaseActive"])
        next_welcome = client.connect()
        check("reconnect_new_channel_same_boot", next_welcome["channel"] != welcome["channel"] and next_welcome["boot"] == welcome["boot"])
        client._write(b'\n@OMI {"unfinished":"working')
        client.connect()
        check("partial_frame_probe_recovery", client.host.ready)
        client._write(b"\n@OMI " + b"w" * (args.max_json_bytes + 64) + b"\n")
        client.connect()
        check("oversize_frame_probe_recovery", client.host.ready)
        client.release()
        client.observe(args.observe_seconds)
        trace.flush()
        raw = args.log.read_bytes()
        text = raw.decode("utf-8", "replace")
        health = Health(4096)
        health.feed(raw)
        check("system_heartbeat", health.report["systemHeartbeats"] > 0)
        check("no_watchdog_or_panic", not health.report["watchdogOrPanic"])
        report["maxPollUs"] = health.report["maxPollUs"]
        report["minReportedHeap"] = min((int(value) for value in re.findall(r"heap=(\d+)", text)), default=None)
        report["result"] = "pass"
    except Exception as error:
        report["result"] = "fail"
        report["error"] = str(error)
        raise
    finally:
        report["roundTrips"] = client.round_trips
        report["finishedAtUtc"] = datetime.now(timezone.utc).isoformat()
        args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")
        if stream.is_open:
            stream.close()
        trace.close()


if __name__ == "__main__":
    main()
